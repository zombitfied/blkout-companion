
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
    image.draggable = false;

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
                    name: "",
                    text: rule
                });
            } else if (rule && typeof rule === "object") {
                rules.push({
                    name: rule.name || "",
                    text: rule.text || rule.rule || ""
                });
            }
        });
    }

    if (Array.isArray(card.specialists)) {
        card.specialists.forEach(specialist => {
            if (specialist.rule) {
                rules.push({
                    name: specialist.name || "",
                    text: specialist.rule
                });
            }
        });
    }

    return rules.filter(rule => rule.text);
}

// =========================================
// REGELTEXTE UNTER DEM BILD
// =========================================

function renderRules(modal, card) {
    const rules = getRules(card);

    // Ohne Regeltexte wird überhaupt kein Regelbereich erzeugt.
    if (rules.length === 0) return;

    const ruleContainer = createElement("div", "card-rules");

    rules.forEach(rule => {
        const entry = createElement("div", "card-rule-entry");

        if (rule.name) {
            entry.append(
                createElement("h3", "card-rule-name", rule.name)
            );
        }

        entry.append(
            createElement("p", "card-rule-text", rule.text)
        );

        ruleContainer.append(entry);
    });

    modal.append(ruleContainer);
}

// =========================================
// MODAL ERSTELLEN
// =========================================

function createCardModal(title) {
    const oldModal = document.querySelector(".modal-overlay");
    if (oldModal) oldModal.remove();

    const overlay = createElement("div", "modal-overlay");
    const modal = createElement("div", "game-modal card-modal");

    const closeButton = createElement("button", "card-modal-close", "×");
    closeButton.type = "button";
    closeButton.setAttribute("aria-label", "Kartenansicht schließen");

    closeButton.addEventListener("click", () => {
        overlay.remove();
    });

    modal.append(closeButton);
    modal.append(createElement("h2", "card-modal-title", title));

    overlay.append(modal);
    document.body.append(overlay);

    overlay.addEventListener("click", event => {
        if (event.target === overlay) overlay.remove();
    });

    return { overlay, modal };
}

// =========================================
// KARTEN-ZOOM MIT WISCHEN
// =========================================

function showCardModal(card) {
    const { modal } = createCardModal(card.name);

    const viewport = createElement("div", "card-image-viewport");

    const image = createCardImage(
        card.images?.front,
        `${card.name} Vorderseite`,
        "zoom-card-image"
    );

    viewport.append(image);
    modal.append(viewport);

    let currentSide = "front";
    let isAnimating = false;

    function changeSide(direction) {
        if (isAnimating) return;

        const nextSide = currentSide === "front" ? "back" : "front";
        const nextImage = card.images?.[nextSide];

        if (!nextImage) return;

        isAnimating = true;

        // Aktuelle Seite aus dem Bild schieben.
        image.classList.remove("slide-in-left", "slide-in-right");
        image.classList.add(
            direction === "left" ? "slide-out-left" : "slide-out-right"
        );

        image.addEventListener("transitionend", function handleExit(event) {
            if (event.propertyName !== "transform") return;

            image.removeEventListener("transitionend", handleExit);

            // Nächste Seite laden.
            currentSide = nextSide;
            image.src = nextImage;
            image.alt = `${card.name} ${
                currentSide === "front" ? "Vorderseite" : "Rückseite"
            }`;

            image.classList.remove("slide-out-left", "slide-out-right");

            // Neue Seite von der Gegenseite hereinschieben.
            image.classList.add(
                direction === "left" ? "slide-in-right" : "slide-in-left"
            );

            // Browser soll zunächst die Startposition darstellen.
            void image.offsetWidth;

            requestAnimationFrame(() => {
                image.classList.remove("slide-in-left", "slide-in-right");
            });

            const finishAnimation = () => {
                if (image.classList.contains("slide-in-left") ||
                    image.classList.contains("slide-in-right")) {
                    return;
                }

                image.removeEventListener("transitionend", finishAnimation);
                isAnimating = false;
            };

            image.addEventListener("transitionend", finishAnimation);

            // Sicherheitsnetz, falls kein transitionend ausgelöst wird.
            window.setTimeout(() => {
                image.removeEventListener("transitionend", finishAnimation);
                image.classList.remove("slide-in-left", "slide-in-right");
                isAnimating = false;
            }, 450);
        }, { once: false });
    }

    // Wischbewegungen nur innerhalb der vergrößerten Kartenansicht.
    let startX = null;
    let startY = null;

    viewport.addEventListener("pointerdown", event => {
        if (event.pointerType === "mouse" && event.button !== 0) return;

        startX = event.clientX;
        startY = event.clientY;
    });

    viewport.addEventListener("pointerup", event => {
        if (startX === null || startY === null) return;

        const deltaX = event.clientX - startX;
        const deltaY = event.clientY - startY;

        startX = null;
        startY = null;

        if (
            Math.abs(deltaX) < 45 ||
            Math.abs(deltaX) < Math.abs(deltaY) * 1.2
        ) {
            return;
        }

        changeSide(deltaX < 0 ? "left" : "right");
    });

    viewport.addEventListener("pointercancel", () => {
        startX = null;
        startY = null;
    });

    // Vorhandene Regeln direkt unter dem Bild anzeigen.
    renderRules(modal, card);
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

        image.addEventListener("click", () => showCardModal(force));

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

            image.addEventListener("click", () => showCardModal(unit));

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
        showMessage(`Force-Daten konnten nicht geladen werden: ${error.message}`);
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
 
