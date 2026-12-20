import {
    checkAPI,
    createGame,
    joinGame
} from "./api.js";

import {
    loadGameData
} from "./data.js";

const STORAGE_KEY = "blkout_saved_games";

// =========================================
// GESPEICHERTE PARTIEN
// =========================================

function getSavedGames() {
    try {
        return JSON.parse(localStorage.getItem(STORAGE_KEY)) || [];
    } catch {
        return [];
    }
}

function saveLocalGame(gameData, playerName) {
    const savedGames = getSavedGames();

    const entry = {
        code: gameData.code,
        player: gameData.player,
        token: gameData.token,
        playerName,
        savedAt: new Date().toISOString()
    };

    const existingIndex = savedGames.findIndex(
        game => game.code === entry.code
    );

    if (existingIndex >= 0) {
        savedGames[existingIndex] = entry;
    } else {
        savedGames.push(entry);
    }

    localStorage.setItem(STORAGE_KEY, JSON.stringify(savedGames));
}

// =========================================
// STATUSMELDUNGEN
// =========================================

function showMessage(message) {
    let output = document.getElementById("appMessage");

    if (!output) {
        output = document.createElement("p");
        output.id = "appMessage";
        output.setAttribute("role", "status");
        document.querySelector("main").prepend(output);
    }

    output.textContent = message;
}

// =========================================
// MODAL-SYSTEM
// =========================================

function createModal() {
    const existingModal = document.querySelector(".modal-overlay");

    if (existingModal) {
        existingModal.remove();
    }

    const overlay = document.createElement("div");
    overlay.className = "modal-overlay";

    const modal = document.createElement("div");
    modal.className = "game-modal";

    overlay.appendChild(modal);
    document.body.appendChild(overlay);

    return { overlay, modal };
}

// =========================================
// SPIELERNAMEN ABFRAGEN
// =========================================

function showNameModal() {
    return new Promise((resolve) => {
        const { overlay, modal } = createModal();

        const heading = document.createElement("h2");
        heading.textContent = "Spielername";

        const description = document.createElement("p");
        description.textContent = "Wie lautet dein Spielername?";

        const input = document.createElement("input");
        input.type = "text";
        input.className = "modal-name-input";
        input.placeholder = "Spielernamen eingeben";
        input.maxLength = 30;
        input.autocomplete = "nickname";
        input.required = true;

        const submitButton = document.createElement("button");
        submitButton.className = "btn modal-copy";
        submitButton.textContent = "Weiter";

        const cancelButton = document.createElement("button");
        cancelButton.className = "modal-close";
        cancelButton.textContent = "Abbrechen";

        let finished = false;

        function closeModal(value) {
            if (finished) return;
            finished = true;
            overlay.remove();
            resolve(value);
        }

        function submitName() {
            const playerName = input.value.trim();

            if (!playerName) {
                input.focus();
                input.placeholder = "Bitte einen Namen eingeben";
                return;
            }

            closeModal(playerName);
        }

        submitButton.addEventListener("click", submitName);
        cancelButton.addEventListener("click", () => closeModal(null));

        input.addEventListener("keydown", (event) => {
            if (event.key === "Enter") submitName();
            if (event.key === "Escape") closeModal(null);
        });

        overlay.addEventListener("click", (event) => {
            if (event.target === overlay) closeModal(null);
        });

        modal.append(
            heading,
            description,
            input,
            submitButton,
            cancelButton
        );

        input.focus();
    });
}

// =========================================
// ERFOLGS- UND INFORMATIONSMODALS
// =========================================

function showModal({
    title,
    message,
    code = null,
    player = null,
    copyButton = false
}) {
    const { overlay, modal } = createModal();

    const heading = document.createElement("h2");
    heading.textContent = title;

    const description = document.createElement("p");
    description.textContent = message;

    modal.append(heading, description);

    if (code) {
        const codeLabel = document.createElement("span");
        codeLabel.className = "modal-code-label";
        codeLabel.textContent = "DEIN SPIELCODE";

        const codeDisplay = document.createElement("div");
        codeDisplay.className = "modal-game-code";
        codeDisplay.textContent = code;

        modal.append(codeLabel, codeDisplay);
    }

    if (player) {
        const playerInfo = document.createElement("p");
        playerInfo.className = "modal-player";
        playerInfo.textContent = `Du bist Spieler ${player}.`;
        modal.appendChild(playerInfo);
    }

    if (copyButton && code) {
        const copy = document.createElement("button");
        copy.className = "btn modal-copy";
        copy.textContent = "Spielcode kopieren";

        copy.addEventListener("click", async () => {
            try {
                await navigator.clipboard.writeText(code);
                copy.textContent = "Spielcode kopiert!";
            } catch {
                copy.textContent = "Kopieren nicht möglich";
            }
        });

        modal.appendChild(copy);
    }

    const closeButton = document.createElement("button");
    closeButton.className = "modal-close";
    closeButton.textContent = "Weiter";

    closeButton.addEventListener("click", () => overlay.remove());

    overlay.addEventListener("click", (event) => {
        if (event.target === overlay) overlay.remove();
    });

    modal.appendChild(closeButton);
}

// =========================================
// ELEMENTE DER STARTSEITE
// =========================================

const createButton = document.getElementById("createGame");
const joinButton = document.getElementById("joinGame");
const gameCodeInput = document.getElementById("gameCode");

// =========================================
// NEUE PARTIE ERSTELLEN
// =========================================

createButton.addEventListener("click", async () => {
    const playerName = await showNameModal();

    if (!playerName) return;

    createButton.disabled = true;
    showMessage("Partie wird erstellt ...");

    try {
        const setup = getPreparedPlayerSetup();
        const result = await createGame(playerName, setup);

        saveLocalGame(result, playerName);

        showMessage(`Partie erstellt! Dein Spielcode lautet: ${result.code}`);

        showModal({
            title: "Partie erstellt!",
            message: "Deine neue BLKOUT-Partie ist bereit. Teile den Spielcode mit deinem Mitspieler.",
            code: result.code,
            player: result.player,
            copyButton: true
        });
    } catch (error) {
        showMessage(`Fehler: ${error.message}`);
    } finally {
        createButton.disabled = false;
    }
});

// =========================================
// EINER PARTIE BEITRETEN
// =========================================

joinButton.addEventListener("click", async () => {
    const code = gameCodeInput.value.trim().toUpperCase();

    if (!code) {
        showMessage("Bitte gib einen Spielcode ein.");
        return;
    }

    const playerName = await showNameModal();

    if (!playerName) return;

    joinButton.disabled = true;
    showMessage("Partie wird gesucht ...");

    try {
        const setup = getPreparedPlayerSetup();
        const result = await joinGame(code, playerName, setup);

        saveLocalGame(result, playerName);

        showMessage(`Du bist der Partie ${result.code} beigetreten!`);

        showModal({
            title: "Beitritt erfolgreich!",
            message: "Du bist der Partie beigetreten. Viel Erfolg auf dem Schlachtfeld!",
            code: result.code,
            player: result.player,
            copyButton: true
        });

        gameCodeInput.value = "";
    } catch (error) {
        showMessage(`Fehler: ${error.message}`);
    } finally {
        joinButton.disabled = false;
    }
});

// =========================================
// SPIELVORBEREITUNG
// =========================================

let selectedGameMode = null;
let selectedGameSize = null;
let selectedGroupCount = null;

const modePanel = document.getElementById("modePanel");
const sizePanel = document.getElementById("sizePanel");
const customSizePanel = document.getElementById("customSizePanel");
const nextStepPanel = document.getElementById("nextStepPanel");

const createPanel = document.getElementById("createPanel");
const joinPanel = document.getElementById("joinPanel");

const setupSummary = document.getElementById("setupSummary");

// Die aktuelle Spielvorbereitung wird für die spätere Force-Auswahl gespeichert.
document.addEventListener("preparationReady", (event) => {
    localStorage.setItem(
        "blkout_preparation",
        JSON.stringify(event.detail)
    );
});

// Liest Spielmodus, Force und Unit Cards und prüft die Auswahl vor dem API-Aufruf.
function getPreparedPlayerSetup() {
    let preparation;
    let forceSelection;

    try {
        preparation = JSON.parse(
            localStorage.getItem("blkout_preparation")
        );

        forceSelection = JSON.parse(
            localStorage.getItem("blkout_prepared_force")
        );
    } catch {
        throw new Error(
            "Die Spielvorbereitung konnte nicht gelesen werden. Bitte beginne die Auswahl erneut."
        );
    }

    if (!preparation || !forceSelection) {
        throw new Error(
            "Bitte wähle zuerst Spielmodus, Spielgröße, Force und Unit Cards aus."
        );
    }

    if (preparation.gameMode !== "multiplayer") {
        throw new Error(
            "Die Online-Partie ist derzeit nur für den Multiplayer-Modus vorbereitet."
        );
    }

    const groupCount = Number(preparation.groupCount);
    const unitIds = forceSelection.unitIds;
    const forceId = forceSelection.forceId;

    if (!Number.isInteger(groupCount) || groupCount < 1 || groupCount > 20) {
        throw new Error(
            "Die ausgewählte Spielgröße ist ungültig. Bitte beginne die Auswahl erneut."
        );
    }

    if (typeof forceId !== "string" || !forceId.trim()) {
        throw new Error("Es wurde keine gültige Force ausgewählt.");
    }

    if (
        !Array.isArray(unitIds) ||
        unitIds.length !== groupCount ||
        unitIds.some(id => typeof id !== "string" || !id.trim())
    ) {
        throw new Error(`Bitte wähle genau ${groupCount} Unit Cards aus.`);
    }

    if (new Set(unitIds).size !== unitIds.length) {
        throw new Error(
            "Eine Unit Card wurde mehrfach ausgewählt. Bitte überprüfe deine Auswahl."
        );
    }

    return {
        gameMode: preparation.gameMode,
        gameSize: preparation.gameSize,
        groupCount,
        forceId: forceId.trim(),
        unitIds
    };
}

// Die Partiefunktionen werden erst nach der Force-Auswahl freigeschaltet.
createPanel.hidden = true;
joinPanel.hidden = true;

// =========================================
// SPIELMODUS
// =========================================

document.getElementById("multiplayerMode").addEventListener("click", () => {
    selectedGameMode = "multiplayer";
    showSizeSelection();
});

document.getElementById("soloMode").addEventListener("click", () => {
    selectedGameMode = "solo";
    showSizeSelection();
});

function showSizeSelection() {
    modePanel.hidden = true;
    sizePanel.hidden = false;
    customSizePanel.hidden = true;
    nextStepPanel.hidden = true;
}

// =========================================
// SPIELGRÖSSE
// =========================================

document.querySelectorAll(".size-option").forEach(button => {
    button.addEventListener("click", () => {
        const size = button.dataset.size;

        if (size === "custom") {
            sizePanel.hidden = true;
            customSizePanel.hidden = false;
            return;
        }

        const groupCounts = {
            small: 1,
            medium: 2,
            large: 3
        };

        selectedGameSize = size;
        selectedGroupCount = groupCounts[size];

        showPreparationSummary();
    });
});

// =========================================
// CUSTOM-SPIELGRÖSSE
// =========================================

document.getElementById("confirmCustomSize").addEventListener("click", () => {
    const input = document.getElementById("customGroups");
    const count = Number(input.value);

    if (!Number.isInteger(count) || count < 1 || count > 20) {
        showMessage("Bitte gib eine Anzahl zwischen 1 und 20 ein.");
        return;
    }

    selectedGameSize = "custom";
    selectedGroupCount = count;

    showPreparationSummary();
});

// =========================================
// ZURÜCK-NAVIGATION
// =========================================

document.getElementById("backToMode").addEventListener("click", () => {
    sizePanel.hidden = true;
    modePanel.hidden = false;
});

document.getElementById("backToSize").addEventListener("click", () => {
    customSizePanel.hidden = true;
    sizePanel.hidden = false;
});

// =========================================
// ZUSAMMENFASSUNG
// =========================================

function showPreparationSummary() {
    modePanel.hidden = true;
    sizePanel.hidden = true;
    customSizePanel.hidden = true;
    nextStepPanel.hidden = false;

    const modeName = selectedGameMode === "multiplayer"
        ? "Multiplayer"
        : "Solo";

    const sizeNames = {
        small: "Small",
        medium: "Medium",
        large: "Large",
        custom: "Custom"
    };

    setupSummary.textContent =
        `Spielmodus: ${modeName} | ` +
        `Spielgröße: ${sizeNames[selectedGameSize]} | ` +
        `Unit Cards pro Spieler: ${selectedGroupCount}`;

    document.dispatchEvent(new CustomEvent("preparationReady", {
        detail: {
            gameMode: selectedGameMode,
            gameSize: selectedGameSize,
            groupCount: selectedGroupCount
        }
    }));

    console.log("Spielvorbereitung:", {
        gameMode: selectedGameMode,
        gameSize: selectedGameSize,
        groupCount: selectedGroupCount
    });
}

// =========================================
// ANWENDUNG STARTEN
// =========================================

async function initializeApp() {
    try {
        await checkAPI();

        showMessage("Server verbunden. Spieldaten werden geladen ...");

        const gameData = await loadGameData();

        const forceCount = gameData.forces.length;

        const unitCount = gameData.forces.reduce(
            (total, force) => total + force.units.length,
            0
        );

        showMessage(
            `Verbindung erfolgreich! ${forceCount} Forces und ${unitCount} Unit Cards geladen.`
        );

        console.log("BLKOUT-Spieldaten:", gameData);

    } catch (error) {
        showMessage(`Fehler beim Start: ${error.message}`);
    }
}

initializeApp();
