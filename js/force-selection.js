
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
    if (text !== undefined && text !== null) element.textContent = text;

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
// KARTENVORSCHAU
// =========================================

function createCardPreview(path, name, className, maxWidth) {
    const wrapper = createElement("div", "card-preview");
    wrapper.style.width = "100%";
    wrapper.style.maxWidth = `${maxWidth}px`;

    const image = createCardImage(path, `${name} Vorderseite`, className);
    image.style.width = "100%";
    image.style.cursor = "zoom-in";

    const hint = createElement("p", "card-image-hint", "Click picture for details");
    hint.style.margin = "5px 0 0";
    hint.style.fontSize = "11px";
    hint.style.lineHeight = "1.3";
    hint.style.color = "var(--text-muted)";
    hint.style.textAlign = "center";

    wrapper.append(image, hint);
    return { wrapper, image };
}

// =========================================
// KEYWORD-KATALOG LADEN
// =========================================

async function loadKeywordCatalog() {
    const path = "./catalog/keywords.json";

    try {
        const response = await fetch(path);

        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }

        const data = await response.json();

        if (!Array.isArray(data.keywords)) {
            throw new Error("In keywords.json fehlt das Array 'keywords'.");
        }

        keywordCatalog = data.keywords;
        console.log(`${keywordCatalog.length} Keywords geladen.`);
    } catch (error) {
        console.warn(`Keyword-Katalog konnte nicht geladen werden: ${error.message}`);
        keywordCatalog = [];
    }
}

// =========================================
// KEYWORDS NORMALISIEREN
// =========================================

function normalizeKeyword(value) {
    return String(value)
        .trim()
        .toLowerCase()
        .replace(/\s*\([^)]*\)\s*$/, "")
        .replace(/\s+/g, " ");
}

function formatKeywordName(value) {
    return String(value)
        .trim()
        .replace(/\s*\([^)]*\)\s*$/, " (X)");
}

function findKeywordDefinition(name) {
    const normalizedName = normalizeKeyword(name);

    return keywordCatalog.find(keyword =>
        normalizeKeyword(keyword.name) === normalizedName ||
        normalizeKeyword(keyword.id) === normalizedName
    ) || null;
}

// =========================================
// KEYWORDS EINER FORCE CARD ERMITTELN
// =========================================

// Ausschließlich Keywords aus armory lesen.
// Keine Unit Cards, Battle Drills oder andere Bereiche.
function collectForceKeywords(force) {
    const found = new Map();

    if (!Array.isArray(force.armory)) {
        return [];
    }

    force.armory.forEach(weapon => {
        if (!Array.isArray(weapon.keywords)) return;

        weapon.keywords.forEach(value => {
            addKeyword(found, value);
        });
    });

    return Array.from(found.values());
}

// =========================================
// KEYWORDS EINER UNIT CARD ERMITTELN
// =========================================

// Unit Cards können Keywords tief in weapons,
// specialists usw. enthalten. Deshalb rekursiv suchen.
function collectUnitKeywords(card) {
    const found = new Map();

    function scan(value) {
        if (!value || typeof value !== "object") return;

        if (Array.isArray(value)) {
            value.forEach(scan);
            return;
        }

        Object.entries(value).forEach(([key, child]) => {
            if (
                (key === "keywords" || key === "abilities") &&
                Array.isArray(child)
            ) {
                child.forEach(item => {
                    if (typeof item === "string") {
                        addKeyword(found, item);
                    } else {
                        scan(item);
                    }
                });
            } else if (child && typeof child === "object") {
                scan(child);
            }
        });
    }

    scan(card);
    return Array.from(found.values());
}

function addKeyword(found, value) {
    if (typeof value !== "string" || !value.trim()) return;

    const originalName = value.trim();
    const key = normalizeKeyword(originalName);

    if (!key || found.has(key)) return;

    found.set(key, {
        name: formatKeywordName(originalName),
        definition: findKeywordDefinition(originalName)
    });
}

// =========================================
// KEYWORD-ANZEIGE
// =========================================

function renderKeywordSection(modal, card, isForceCard = false) {
    const keywords = isForceCard
        ? collectForceKeywords(card)
        : collectUnitKeywords(card);

    if (keywords.length === 0) return;

    const availableDefinitions = keywords.filter(item => {
        const definition = item.definition;

        return (
            definition &&
            typeof definition.rule === "string" &&
            definition.rule.trim() !== "" &&
            definition.definitionStatus !== "pending" &&
            definition.rule.trim().toLowerCase() !== "keyword"
        );
    });

    const keywordSection = createElement("section", "keyword-section");
    keywordSection.append(createElement("h3", "keyword-heading", "Keywords"));

    const keywordList = createElement("div", "keyword-list");

    keywords.forEach(item => {
        const term = createElement("span", "keyword-term", item.name);

        term.tabIndex = 0;
        term.setAttribute("role", "button");
        term.setAttribute("aria-label", `Erklärungen anzeigen: ${item.name}`);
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

    const explanationPanel = createElement("div", "keyword-explanations");
    explanationPanel.hidden = true;

    availableDefinitions.forEach(item => {
        const entry = createElement("article", "keyword-explanation");
        const name = createElement("h4", "keyword-explanation-name", item.name);
        const text = createElement("p", "keyword-explanation-text", item.definition.rule);

        name.style.display = "inline";
        name.style.margin = "0 6px 0 0";
        text.style.display = "inline";

        entry.append(name, text);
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

    const closeButton = createElement("button", "modal-x-close", "×");
    closeButton.type = "button";
    closeButton.setAttribute("aria-label", "Schließen");
    closeButton.addEventListener("click", () => overlay.remove());

    const header = createElement("div", "card-modal-header");
    header.append(heading, closeButton);

    modal.append(header);
    overlay.append(modal);
    document.body.append(overlay);

    overlay.addEventListener("click", event => {
        if (event.target === overlay) overlay.remove();
    });

    return { overlay, modal };
}

// =========================================
// KARTENDETAILANSICHT
// =========================================

function showCardModal(card, isForceCard = false) {
    const { overlay, modal } = createCardModal(card.name);
    const imageWrapper = createElement("div", "zoom-card-wrapper");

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

    let currentSide = "front";
    let startX = null;
    let startY = null;

    function changeSide() {
        const nextSide = currentSide === "front" ? "back" : "front";
        const nextImage = card.images?.[nextSide];

        if (!nextImage) return;

        currentSide = nextSide;
        image.classList.remove("card-flip-animation");
        void image.offsetWidth;

        image.src = nextImage;
        image.alt = `${card.name} ${currentSide === "front" ? "Vorderseite" : "Rückseite"}`;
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

        if (Math.abs(deltaX) > 45 && Math.abs(deltaX) > Math.abs(deltaY) * 1.2) {
            changeSide();
        }

        startX = null;
        startY = null;
    });

    image.addEventListener("pointercancel", () => {
        startX = null;
        startY = null;
    });

    renderKeywordSection(modal, card, isForceCard);

    function handleEscape(event) {
        if (event.key === "Escape") {
            overlay.remove();
            document.removeEventListener("keydown", handleEscape);
        }
    }

    document.addEventListener("keydown", handleEscape);

    const observer = new MutationObserver(() => {
        if (!document.body.contains(overlay)) {
            document.removeEventListener("keydown", handleEscape);
            observer.disconnect();
        }
    });

    observer.observe(document.body, { childList: true, subtree: true });
}

// =========================================
// FORCE-KARTE ANZEIGEN
// =========================================

function renderForceCard(force) {
    forceCardDisplay.replaceChildren();
    forceCardDisplay.append(createElement("h3", "card-section-heading", "Force Card"));

    const preview = createCardPreview(
        force.images?.front,
        force.name,
        "force-card-image",
        420
    );

    preview.image.addEventListener("click", () => showCardModal(force, true));
    forceCardDisplay.append(preview.wrapper);
}

// =========================================
// UNIT CARDS ANZEIGEN
// =========================================

function renderUnitCards() {
    unitCardsDisplay.replaceChildren();
    if (!selectedForce) return;

    selectedForce.units.forEach(unit => {
        const card = createElement("article", "unit-card-entry");
        card.append(createElement("h3", "unit-card-title", unit.name));

        const preview = createCardPreview(
            unit.images?.front,
            unit.name,
            "unit-card-image",
            300
        );

        preview.image.addEventListener("click", () => showCardModal(unit));

        const selection = createElement("label", "unit-selection");
        const checkbox = document.createElement("input");

        checkbox.type = "checkbox";
        checkbox.checked = selectedUnits.has(unit.id);

        checkbox.addEventListener("change", () => {
            if (checkbox.checked) {
                if (selectedUnits.size >= requiredUnitCount) {
                    checkbox.checked = false;
                    showMessage(`Du kannst maximal ${requiredUnitCount} Unit Cards auswählen.`);
                    return;
                }
                selectedUnits.add(unit.id);
            } else {
                selectedUnits.delete(unit.id);
            }

            updateSelectionCount();
        });

        selection.append(checkbox, createElement("span", "", "Für Partie auswählen"));
        card.append(preview.wrapper, selection);
        unitCardsDisplay.append(card);
    });
}

// =========================================
// AUSWAHLZÄHLER
// =========================================

function updateSelectionCount() {
    unitSelectionCount.textContent = `${selectedUnits.size} von ${requiredUnitCount} ausgewählt`;
    confirmButton.disabled = selectedUnits.size !== requiredUnitCount;
}

// =========================================
// FORCE AUSWÄHLEN
// =========================================

forceSelect.addEventListener("change", () => {
    selectedForce = gameData.forces.find(force => force.id === forceSelect.value) || null;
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
    if (!selectedForce || selectedUnits.size !== requiredUnitCount) return;

    const selection = {
        forceId: selectedForce.id,
        unitIds: Array.from(selectedUnits)
    };

    localStorage.setItem("blkout_prepared_force", JSON.stringify(selection));
    showMessage(`${selectedForce.name}: ${selectedUnits.size} Unit Cards ausgewählt.`);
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
    if (output) output.textContent = message;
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
                unit.images = catalog.unitImages?.[unitPath] || {};
            });

            const option = document.createElement("option");
            option.value = force.id;
            option.textContent = force.name;
            forceSelect.append(option);
        });
    } catch (error) {
        showMessage(`Force-Daten konnten nicht geladen werden: ${error.message}`);
        console.error(error);
    }
}

initializeSelection();
