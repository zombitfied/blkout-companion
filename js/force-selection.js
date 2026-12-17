
import { loadGameData } from "./data.js";

let gameData = null;
let keywordCatalog = [];
let requiredUnitCount = 1;
let selectedForce = null;
let selectedUnits = new Set();

const selectionPanel = document.getElementById("forceSelectionPanel");
const forceSelect = document.getElementById("forceSelect");
const forceCardDisplay = document.getElementById("forceCardDisplay");
const unitCardsDisplay = document.getElementById("unitCardsDisplay");
const unitSelectionCount = document.getElementById("unitSelectionCount");
const confirmButton = document.getElementById("confirmForceSelection");

// =========================================
// ELEMENTE ERSTELLEN
// =========================================

function createElement(tag, className = "", text = "") {
    const element = document.createElement(tag);

    if (className) element.className = className;
    if (text !== undefined && text !== null) {
        element.textContent = text;
    }

    return element;
}

function createCardImage(path, alt, className = "") {
    const image = document.createElement("img");

    image.src = path || "";
    image.alt = alt;
    image.className = className;
    image.loading = "lazy";
    image.draggable = false;

    image.addEventListener("error", () => {
        image.alt = "Bild konnte nicht geladen werden";
        image.classList.add("image-error");
    });

    return image;
}

// =========================================
// KEYWORD-KATALOG LADEN
// =========================================

async function loadKeywordCatalog() {
    const possiblePaths = [
        "./keywords.json",
        "./catalog/keywords.json"
    ];

    for (const path of possiblePaths) {
        try {
            const response = await fetch(path);

            if (!response.ok) continue;

            const data = await response.json();

            if (Array.isArray(data.keywords)) {
                keywordCatalog = data.keywords;
                console.log(
                    `${keywordCatalog.length} Keywords geladen.`
                );
                return;
            }
        } catch (error) {
            console.warn(`Keyword-Datei nicht gefunden: ${path}`);
        }
    }

    console.warn(
        "Kein Keyword-Katalog gefunden. Begriffe werden ohne Erklärungen angezeigt."
    );
}

// =========================================
// KEYWORD-NAMEN NORMALISIEREN
// =========================================

function normalizeKeyword(value) {
    return String(value)
        .trim()
        .toLowerCase()
        .replace(/\s*\([^)]*\)\s*$/, "")
        .replace(/\s+/g, " ");
}

function findKeywordDefinition(name) {
    const normalizedName = normalizeKeyword(name);

    return keywordCatalog.find(keyword => {
        return (
            normalizeKeyword(keyword.name) === normalizedName ||
            normalizeKeyword(keyword.id) === normalizedName
        );
    }) || null;
}

// =========================================
// KEYWORDS AUS KARTEN ERMITTELN
// =========================================

function collectKeywords(card) {
    const found = new Map();

    function addKeyword(value) {
        if (typeof value !== "string" || !value.trim()) return;

        const displayName = value.trim();
        const key = normalizeKeyword(displayName);

        if (!key || found.has(key)) return;

        found.set(key, {
            name: displayName,
            definition: findKeywordDefinition(displayName)
        });
    }

    function scanObject(value) {
        if (!value || typeof value !== "object") return;

        if (Array.isArray(value)) {
            value.forEach(scanObject);
            return;
        }

        Object.entries(value).forEach(([key, entry]) => {
            if (
                key === "keywords" ||
                key === "abilities"
            ) {
                if (Array.isArray(entry)) {
                    entry.forEach(addKeyword);
                } else if (typeof entry === "string") {
                    addKeyword(entry);
                }
            } else if (
                entry &&
                typeof entry === "object"
            ) {
                scanObject(entry);
            }
        });
    }

    scanObject(card);

    return Array.from(found.values());
}

// =========================================
// ZUSÄTZLICHE SONDERREGELN ERMITTELN
// =========================================

function collectSpecialRules(card) {
    const rules = [];
    const seen = new Set();

    function addRule(name, text) {
        if (!text) return;

        const cleanText = String(text).trim();
        if (!cleanText) return;

        const key = cleanText.toLowerCase();

        if (seen.has(key)) return;

        seen.add(key);

        rules.push({
            name: name || "Sonderregel",
            text: cleanText
        });
    }

    [
        "specialRules",
        "unitRules",
        "forceRules"
    ].forEach(property => {
        const entries = card[property];

        if (!Array.isArray(entries)) return;

        entries.forEach((entry, index) => {
            if (typeof entry === "string") {
                addRule(`Regel ${index + 1}`, entry);
            } else if (entry && typeof entry === "object") {
                addRule(
                    entry.name || `Regel ${index + 1}`,
                    entry.text || entry.rule || ""
                );
            }
        });
    });

    return rules;
}

// =========================================
// KEYWORD- UND REGELANZEIGE
// =========================================

function renderKeywordSection(modal, card) {
    const keywords = collectKeywords(card);
    const specialRules = collectSpecialRules(card);

    const availableDefinitions = keywords.filter(item => {
        const definition = item.definition;

        return (
            definition &&
            definition.rule &&
            definition.definitionStatus !== "pending" &&
            definition.rule.trim().toLowerCase() !== "keyword"
        );
    });

    if (keywords.length === 0 && specialRules.length === 0) {
        return;
    }

    // Keyword-Begriffe als einfacher roter Text
    if (keywords.length > 0) {
        const keywordSection = createElement(
            "section",
            "keyword-section"
        );

        keywordSection.append(
            createElement("h3", "keyword-heading", "Keywords")
        );

        const keywordList = createElement(
            "div",
            "keyword-list"
        );

        keywords.forEach(item => {
            const term = createElement(
                "span",
                "keyword-term",
                item.name
            );

            term.tabIndex = 0;
            term.setAttribute("role", "button");
            term.setAttribute(
                "aria-label",
                `Erklärungen anzeigen: ${item.name}`
            );

            term.addEventListener("click", toggleExplanations);

            term.addEventListener("keydown", event => {
                if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    toggleExplanations();
                }
            });

            keywordList.append(term);
        });

        keywordSection.append(keywordList);
        modal.append(keywordSection);
    }

    // Ein gemeinsamer Erklärungsbereich für alle Keywords
    const explanationPanel = createElement(
        "div",
        "keyword-explanations"
    );

    explanationPanel.hidden = true;

    availableDefinitions.forEach(item => {
        const entry = createElement(
            "article",
            "keyword-explanation"
        );

        entry.append(
            createElement(
                "h4",
                "keyword-explanation-name",
                item.name
            ),
            createElement(
                "p",
                "keyword-explanation-text",
                item.definition.rule
            )
        );

        explanationPanel.append(entry);
    });

    // Zusätzliche Sonderregeln, die nicht als Keyword vorliegen
    specialRules.forEach(rule => {
        const entry = createElement(
            "article",
            "keyword-explanation"
        );

        entry.append(
            createElement(
                "h4",
                "keyword-explanation-name",
                rule.name
            ),
            createElement(
                "p",
                "keyword-explanation-text",
                rule.text
            )
        );

        explanationPanel.append(entry);
    });

    if (explanationPanel.children.length > 0) {
        modal.append(explanationPanel);
    }

    function toggleExplanations() {
        if (explanationPanel.children.length === 0) return;

        explanationPanel.hidden = !explanationPanel.hidden;
    }
}

// =========================================
// MODAL ERSTELLEN
// =========================================

function createCardModal(title) {
    document.querySelector(".modal-overlay")?.remove();

    const overlay = createElement("div", "modal-overlay");
    const modal = createElement("div", "game-modal card-modal");

    const heading = createElement("h2", "", title);

    const closeButton = createElement(
        "button",
        "modal-x-close",
        "×"
    );

    closeButton.type = "button";
    closeButton.setAttribute("aria-label", "Schließen");

    closeButton.addEventListener("click", () => {
        overlay.remove();
    });

    const header = createElement("div", "card-modal-header");
    header.append(heading, closeButton);

    modal.append(header);
    overlay.append(modal);
    document.body.append(overlay);

    overlay.addEventListener("click", event => {
        if (event.target === overlay) {
            overlay.remove();
        }
    });

    return { overlay, modal };
}

// =========================================
// KARTENDETAILANSICHT
// =========================================

function showCardModal(card, isForceCard = false) {
    const { overlay, modal } = createCardModal(card.name);

    const imageWrapper = createElement(
        "div",
        "zoom-card-wrapper"
    );

    const imageClass = isForceCard
        ? "zoom-card-image force-card-zoom-image"
        : "zoom-card-image";

    const image = createCardImage(
        card.images?.front,
        `${card.name} Vorderseite`,
        imageClass
    );

    imageWrapper.append(image);
    modal.append(imageWrapper);

    // Vorder- und Rückseite wechseln
    let currentSide = "front";
    let startX = null;
    let startY = null;

    function changeSide() {
        const nextSide =
            currentSide === "front" ? "back" : "front";

        const nextImage = card.images?.[nextSide];

        if (!nextImage) return;

        currentSide = nextSide;

        image.classList.remove("card-flip-animation");

        void image.offsetWidth;

        image.src = nextImage;
        image.alt = `${card.name} ${
            currentSide === "front" ? "Vorderseite" : "Rückseite"
        }`;

        image.classList.add("card-flip-animation");
    }

    image.addEventListener("pointerdown", event => {
        startX = event.clientX;
        startY = event.clientY;
    });

    image.addEventListener("pointerup", event => {
        if (startX === null || startY === null) return;

        const deltaX = event.clientX - startX;
        const deltaY = event.clientY - startY;

        if (
            Math.abs(deltaX) > 45 &&
            Math.abs(deltaX) > Math.abs(deltaY) * 1.2
        ) {
            changeSide();
        }

        startX = null;
        startY = null;
    });

    image.addEventListener("pointercancel", () => {
        startX = null;
        startY = null;
    });

    // Keywords und zusätzliche Regeln
    renderKeywordSection(modal, card);

    // Schließen mit Escape
    function handleEscape(event) {
        if (event.key === "Escape") {
            overlay.remove();
            document.removeEventListener("keydown", handleEscape);
        }
    }

    document.addEventListener("keydown", handleEscape);

    overlay.addEventListener("remove", () => {
        document.removeEventListener("keydown", handleEscape);
    });
}

// =========================================
// FORCE-KARTE ANZEIGEN
// =========================================

function renderForceCard(force) {
    forceCardDisplay.replaceChildren();

    forceCardDisplay.append(
        createElement("h3", "card-section-heading", "Force Card")
    );

    const sides = createElement("div", "force-card-sides");

    ["front", "back"].forEach(side => {
        const wrapper = createElement("div", "card-side");

        const label = createElement(
            "p",
            "card-side-label",
            side === "front" ? "Vorderseite" : "Rückseite"
        );

        const image = createCardImage(
            force.images?.[side],
            `${force.name} ${label.textContent}`,
            "force-card-image"
        );

        image.addEventListener("click", () => {
            showCardModal(force, true);
        });

        wrapper.append(label, image);
        sides.append(wrapper);
    });

    forceCardDisplay.append(sides);
}

// =========================================
// UNIT CARDS ANZEIGEN
// =========================================

function renderUnitCards() {
    unitCardsDisplay.replaceChildren();

    if (!selectedForce) return;

    selectedForce.units.forEach(unit => {
        const card = createElement("article", "unit-card-entry");

        card.append(
            createElement("h3", "unit-card-title", unit.name)
        );

        const images = createElement("div", "unit-card-images");

        ["front", "back"].forEach(side => {
            const wrapper = createElement("div", "card-side");

            const label = createElement(
                "p",
                "card-side-label",
                side === "front" ? "Vorderseite" : "Rückseite"
            );

            const image = createCardImage(
                unit.images?.[side],
                `${unit.name} ${label.textContent}`,
                "unit-card-image"
            );

            image.addEventListener("click", () => {
                showCardModal(unit, false);
            });

            wrapper.append(label, image);
            images.append(wrapper);
        });

        const selection = createElement("label", "unit-selection");
        const checkbox = document.createElement("input");

        checkbox.type = "checkbox";
        checkbox.checked = selectedUnits.has(unit.id);

        checkbox.addEventListener("change", () => {
            if (checkbox.checked) {
                if (selectedUnits.size >= requiredUnitCount) {
                    checkbox.checked = false;

                    showMessage(
                        `Du kannst maximal ${requiredUnitCount} Unit Cards auswählen.`
                    );

                    return;
                }

                selectedUnits.add(unit.id);
            } else {
                selectedUnits.delete(unit.id);
            }

            updateSelectionCount();
        });

        selection.append(
            checkbox,
            createElement("span", "", "Für Partie auswählen")
        );

        card.append(images, selection);
        unitCardsDisplay.append(card);
    });
}

// =========================================
// AUSWAHLZÄHLER
// =========================================

function updateSelectionCount() {
    unitSelectionCount.textContent =
        `${selectedUnits.size} von ${requiredUnitCount} ausgewählt`;

    confirmButton.disabled =
        selectedUnits.size !== requiredUnitCount;
}

// =========================================
// FORCE AUSWÄHLEN
// =========================================

forceSelect.addEventListener("change", () => {
    selectedForce = gameData.forces.find(
        force => force.id === forceSelect.value
    ) || null;

    selectedUnits.clear();

    if (!selectedForce) {
        forceCardDisplay.replaceChildren();
        unitCardsDisplay.replaceChildren();
        updateSelectionCount();
        return;
    }

    renderForceCard(selectedForce);
    renderUnitCards();
    updateSelectionCount();
});

// =========================================
// AUSWAHL BESTÄTIGEN
// =========================================

confirmButton.addEventListener("click", () => {
    if (
        !selectedForce ||
        selectedUnits.size !== requiredUnitCount
    ) {
        return;
    }

    const selection = {
        forceId: selectedForce.id,
        unitIds: Array.from(selectedUnits)
    };

    localStorage.setItem(
        "blkout_prepared_force",
        JSON.stringify(selection)
    );

    showMessage(
        `${selectedForce.name}: ${selectedUnits.size} Unit Cards ausgewählt.`
    );

    console.log("Vorbereitete Force:", selection);
});

// =========================================
// VORBEREITUNG EMPFANGEN
// =========================================

document.addEventListener("preparationReady", event => {
    requiredUnitCount = event.detail.groupCount;

    selectedUnits.clear();
    selectedForce = null;

    forceSelect.value = "";
    forceCardDisplay.replaceChildren();
    unitCardsDisplay.replaceChildren();

    updateSelectionCount();

    selectionPanel.hidden = false;
});

// =========================================
// STATUSMELDUNG
// =========================================

function showMessage(message) {
    const output = document.getElementById("appMessage");

    if (output) {
        output.textContent = message;
    }
}

// =========================================
// DATEN LADEN
// =========================================

async function initializeSelection() {
    try {
        gameData = await loadGameData();

        await loadKeywordCatalog();

        const catalog = gameData.catalog;

        gameData.forces.forEach((force, forceIndex) => {
            const forceEntry = catalog.forces[forceIndex];

            force.images = forceEntry.images || {};

            force.units.forEach((unit, unitIndex) => {
                const unitPath = forceEntry.units[unitIndex];

                unit.images =
                    catalog.unitImages?.[unitPath] || {};
            });

            const option = document.createElement("option");

            option.value = force.id;
            option.textContent = force.name;

            forceSelect.append(option);
        });

    } catch (error) {
        showMessage(
            `Force-Daten konnten nicht geladen werden: ${error.message}`
        );

        console.error(error);
    }
}

initializeSelection();
