
import { loadGameData } from "./data.js";

let gameData = null;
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

    image.addEventListener("error", () => {
        image.alt = "Bild konnte nicht geladen werden";
        image.classList.add("image-error");
    });

    return image;
}

// =========================================
// REGELTEXTE ERMITTELN
// =========================================

function getRules(card) {
    const rules = [];

    if (Array.isArray(card.specialRules)) {
        card.specialRules.forEach((rule, index) => {
            if (typeof rule === "string") {
                rules.push({
                    name: `Sonderregel ${index + 1}`,
                    text: rule
                });
            } else if (rule && typeof rule === "object") {
                rules.push({
                    name: rule.name || `Sonderregel ${index + 1}`,
                    text: rule.text || rule.rule || ""
                });
            }
        });
    }

    if (Array.isArray(card.specialists)) {
        card.specialists.forEach(specialist => {
            if (specialist.rule) {
                rules.push({
                    name: specialist.name || "Spezialistenregel",
                    text: specialist.rule
                });
            }
        });
    }

    return rules.filter(rule => rule.text);
}

// =========================================
// MODAL ERSTELLEN
// =========================================

function createCardModal(title) {
    const oldModal = document.querySelector(".modal-overlay");

    if (oldModal) {
        oldModal.remove();
    }

    const overlay = createElement("div", "modal-overlay");
    const modal = createElement("div", "game-modal card-modal");

    modal.append(createElement("h2", "", title));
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
// REGELTEXT-MODAL
// =========================================

function showRuleModal(rule) {
    const { modal } = createCardModal(rule.name);

    modal.append(
        createElement("p", "rule-modal-text", rule.text)
    );

    const closeButton = createElement("button", "modal-close", "Zurück");

    closeButton.addEventListener("click", () => {
        document.querySelector(".modal-overlay")?.remove();
    });

    modal.append(closeButton);
}

// =========================================
// KARTEN-ZOOM MIT WISCHGESTEN
// =========================================

function showCardModal(card, showRules = true) {
    const { modal } = createCardModal(card.name);

    let currentSide = "front";
    let pointerStartX = 0;
    let pointerStartY = 0;

    const image = createCardImage(
        card.images?.front,
        `${card.name} Vorderseite`,
        "zoom-card-image"
    );

    modal.append(image);

    // Kartenbild zwischen Vorder- und Rückseite wechseln
    function showSide(side) {
        const imagePath = card.images?.[side];

        if (!imagePath) return;

        currentSide = side;
        image.src = imagePath;
        image.alt = `${card.name} ${
            side === "front" ? "Vorderseite" : "Rückseite"
        }`;
    }

    // Wischbewegungen nur innerhalb der Detailansicht
    image.addEventListener("pointerdown", event => {
        pointerStartX = event.clientX;
        pointerStartY = event.clientY;
    });

    image.addEventListener("pointerup", event => {
        const deltaX = event.clientX - pointerStartX;
        const deltaY = event.clientY - pointerStartY;

        // Nur deutliche horizontale Wischbewegungen berücksichtigen
        if (
            Math.abs(deltaX) < 45 ||
            Math.abs(deltaX) < Math.abs(deltaY) * 1.2
        ) {
            return;
        }

        if (deltaX < 0) {
            // Nach links: Rückseite
            showSide("back");
        } else {
            // Nach rechts: Vorderseite
            showSide("front");
        }
    });

    if (showRules) {
        modal.append(
            createElement("h3", "modal-section-heading", "Sonderregeln")
        );

        const rules = getRules(card);

        if (rules.length === 0) {
            modal.append(
                createElement(
                    "p",
                    "no-rules",
                    "Für diese Karte sind aktuell keine separaten Regeltexte hinterlegt."
                )
            );
        } else {
            const ruleList = createElement("div", "modal-rule-list");

            rules.forEach(rule => {
                const button = createElement("button", "rule-list-button");

                button.append(
                    createElement("span", "", rule.name),
                    createElement("span", "", "›")
                );

                button.addEventListener("click", () => {
                    showRuleModal(rule);
                });

                ruleList.append(button);
            });

            modal.append(ruleList);
        }
    }

    const closeButton = createElement("button", "modal-close", "Schließen");

    closeButton.addEventListener("click", () => {
        document.querySelector(".modal-overlay")?.remove();
    });

    modal.append(closeButton);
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
// DATEN LADEN
// =========================================

async function initializeSelection() {
    try {
        gameData = await loadGameData();

        // Bildpfade aus dem Katalog ergänzen.
        const catalog = gameData.catalog;

        gameData.forces.forEach((force, forceIndex) => {
            const forceEntry = catalog.forces[forceIndex];

            force.images = forceEntry.images;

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
        showMessage(
            `Force-Daten konnten nicht geladen werden: ${error.message}`
        );
    }
}

// =========================================
// STATUSMELDUNG
// =========================================

function showMessage(message) {
    const output = document.getElementById("appMessage");

    if (output) {
        output.textContent = message;
    }
}

initializeSelection();
