
import { loadGameData } from "./data.js";

let gameData = null;
let keywordData = null;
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
// ELEMENT ERSTELLEN
// =========================================

function createElement(tag, className = "", text = "") {
    const element = document.createElement(tag);

    if (className) element.className = className;
    if (text) element.textContent = text;

    return element;
}

// =========================================
// BILDER ERSTELLEN
// =========================================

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
// KEYWORD-DATEN LADEN
// =========================================

async function loadKeywordData() {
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
                return data;
            }
        } catch (error) {
            // Nächsten möglichen Pfad versuchen.
        }
    }

    console.warn("keywords.json konnte nicht geladen werden.");

    return { keywords: [] };
}

// =========================================
// KEYWORDS EINER KARTE SAMMELN
// =========================================

function collectKeywords(card) {
    const found = new Set();

    function scan(value) {
        if (!value || typeof value !== "object") return;

        if (Array.isArray(value)) {
            value.forEach(scan);
            return;
        }

        Object.entries(value).forEach(([key, entry]) => {
            if (key === "keywords" && Array.isArray(entry)) {
                entry.forEach(keyword => {
                    if (typeof keyword === "string") {
                        found.add(keyword.trim());
                    }
                });
            } else if (entry && typeof entry === "object") {
                scan(entry);
            }
        });
    }

    scan(card);

    return Array.from(found);
}

// =========================================
// KEYWORDS MIT REGELTEXTEN ABGLEICHEN
// =========================================

function getKeywordDefinitions(card) {
    if (!keywordData || !Array.isArray(keywordData.keywords)) {
        return [];
    }

    const cardKeywords = collectKeywords(card);

    return cardKeywords
        .map(keywordName => {
            return keywordData.keywords.find(entry =>
                entry.name?.toLowerCase() === keywordName.toLowerCase() ||
                entry.id?.toLowerCase() === keywordName.toLowerCase()
            );
        })
        .filter(entry =>
            entry &&
            typeof entry.rule === "string" &&
            entry.rule.trim() !== "" &&
            entry.definitionStatus !== "pending" &&
            entry.rule.trim().toLowerCase() !== "keyword"
        )
        .filter((entry, index, array) =>
            array.findIndex(other => other.id === entry.id) === index
        );
}

// =========================================
// MODAL ERSTELLEN
// =========================================

function createCardModal(title) {
    document.querySelector(".modal-overlay")?.remove();

    const overlay = createElement("div", "modal-overlay");
    const modal = createElement("div", "game-modal card-modal");

    const heading = createElement(
        "h2",
        "card-modal-title",
        title
    );

    const closeButton = createElement(
        "button",
        "card-modal-x",
        "×"
    );

    closeButton.type = "button";
    closeButton.setAttribute(
        "aria-label",
        "Kartenansicht schließen"
    );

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
// KEYWORD-ANZEIGE
// =========================================

function renderKeywordRules(card, modal) {
    const definitions = getKeywordDefinitions(card);

    // Ohne gültige Erklärungen keinen Bereich anzeigen.
    if (definitions.length === 0) return;

    const keywordArea = createElement("div", "keyword-area");

    const keywordHeading = createElement(
        "h3",
        "keyword-heading",
        "Keywords"
    );

    const keywordButtons = createElement(
        "div",
        "keyword-buttons"
    );

    const explanations = createElement(
        "div",
        "keyword-explanations"
    );

    explanations.hidden = true;

    definitions.forEach(definition => {
        const button = createElement(
            "button",
            "keyword-button",
            definition.name
        );

        button.type = "button";

        button.addEventListener("click", () => {
            explanations.hidden = !explanations.hidden;

            keywordButtons
                .querySelectorAll(".keyword-button")
                .forEach(entry => {
                    entry.classList.toggle(
                        "active",
                        !explanations.hidden
                    );
                });
        });

        keywordButtons.append(button);

        const explanation = createElement(
            "article",
            "keyword-explanation"
        );

        explanation.append(
            createElement("h4", "", definition.name),
            createElement("p", "", definition.rule)
        );

        explanations.append(explanation);
    });

    keywordArea.append(
        keywordHeading,
        keywordButtons,
        explanations
    );

    modal.append(keywordArea);
}

// =========================================
// KARTEN-ZOOM MIT SWIPE-ANIMATION
// =========================================

function showCardModal(card, isForceCard = false) {
    const { overlay, modal } = createCardModal(card.name);

    const imageClass = isForceCard
        ? "zoom-card-image force-card-zoom-image"
        : "zoom-card-image";

    const image = createCardImage(
        card.images?.front,
        `${card.name} Vorderseite`,
        imageClass
    );

    const imageArea = createElement(
        "div",
        "card-image-area"
    );

    imageArea.append(image);
    modal.append(imageArea);

    let currentSide = "front";
    let animationRunning = false;
    let pointerStart = null;

    function changeSide(direction) {
        if (animationRunning) return;

        const nextSide =
            currentSide === "front" ? "back" : "front";

        const nextImage = card.images?.[nextSide];

        if (!nextImage) return;

        animationRunning = true;

        const exitClass = direction === "left"
            ? "card-slide-out-left"
            : "card-slide-out-right";

        const enterClass = direction === "left"
            ? "card-slide-in-right"
            : "card-slide-in-left";

        image.classList.add(exitClass);

        window.setTimeout(() => {
            currentSide = nextSide;

            image.src = nextImage;
            image.alt =
                `${card.name} ${
                    currentSide === "front"
                        ? "Vorderseite"
                        : "Rückseite"
                }`;

            image.classList.remove(exitClass);
            image.classList.add(enterClass);

            requestAnimationFrame(() => {
                requestAnimationFrame(() => {
                    image.classList.remove(enterClass);
                });
            });

            window.setTimeout(() => {
                animationRunning = false;
            }, 220);

        }, 160);
    }

    // Wischbewegungen nur im Kartenmodal.
    image.addEventListener("pointerdown", event => {
        pointerStart = {
            x: event.clientX,
            y: event.clientY
        };
    });

    image.addEventListener("pointerup", event => {
        if (!pointerStart) return;

        const deltaX = event.clientX - pointerStart.x;
        const deltaY = event.clientY - pointerStart.y;

        pointerStart = null;

        if (
            Math.abs(deltaX) < 45 ||
            Math.abs(deltaX) < Math.abs(deltaY) * 1.2
        ) {
            return;
        }

        changeSide(deltaX < 0 ? "left" : "right");
    });

    image.addEventListener("pointercancel", () => {
        pointerStart = null;
    });

    // Tastatursteuerung.
    modal.tabIndex = -1;
    modal.focus();

    modal.addEventListener("keydown", event => {
        if (event.key === "ArrowLeft") {
            changeSide("left");
        }

        if (event.key === "ArrowRight") {
            changeSide("right");
        }

        if (event.key === "Escape") {
            overlay.remove();
        }
    });

    // Keyword-Erklärungen unter dem Kartenbild.
    renderKeywordRules(card, modal);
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
                showCardModal(unit);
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
    if (!selectedForce || selectedUnits.size !== requiredUnitCount) {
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
        const results = await Promise.all([
            loadGameData(),
            loadKeywordData()
        ]);

        gameData = results[0];
        keywordData = results[1];

        const catalog = gameData.catalog;

        gameData.forces.forEach((force, forceIndex) => {
            const forceEntry = catalog.forces[forceIndex];

            force.images = forceEntry.images;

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
    }
}

initializeSelection();
