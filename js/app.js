
import {
    checkAPI,
    createGame,
    joinGame
} from "./api.js";

const STORAGE_KEY = "blkout_saved_games";

// =========================================
// GESPEICHERTE PARTIEN
// =========================================

// Gespeicherte Partien laden
function getSavedGames() {
    try {
        return JSON.parse(localStorage.getItem(STORAGE_KEY)) || [];
    } catch {
        return [];
    }
}

// Partie lokal speichern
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

    localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify(savedGames)
    );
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
// ALLGEMEINES MODAL-SYSTEM
// =========================================

function showModal({
    title,
    message,
    code = null,
    player = null,
    copyButton = false
}) {
    // Verhindert mehrere gleichzeitig geöffnete Modals
    const existingModal = document.querySelector(".modal-overlay");

    if (existingModal) {
        existingModal.remove();
    }

    // Hintergrund erstellen
    const overlay = document.createElement("div");
    overlay.className = "modal-overlay";

    // Modal-Fenster erstellen
    const modal = document.createElement("div");
    modal.className = "game-modal";

    // Überschrift
    const heading = document.createElement("h2");
    heading.textContent = title;

    // Beschreibung
    const description = document.createElement("p");
    description.textContent = message;

    modal.append(heading, description);

    // Optional: Spielcode anzeigen
    if (code) {
        const codeLabel = document.createElement("span");
        codeLabel.className = "modal-code-label";
        codeLabel.textContent = "DEIN SPIELCODE";

        const codeDisplay = document.createElement("div");
        codeDisplay.className = "modal-game-code";
        codeDisplay.textContent = code;

        modal.append(codeLabel, codeDisplay);
    }

    // Optional: Spieler anzeigen
    if (player) {
        const playerInfo = document.createElement("p");
        playerInfo.className = "modal-player";
        playerInfo.textContent = `Du bist Spieler ${player}.`;

        modal.appendChild(playerInfo);
    }

    // Optional: Spielcode kopieren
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

    // Weiter-Button
    const closeButton = document.createElement("button");
    closeButton.className = "modal-close";
    closeButton.textContent = "Weiter";

    const closeModal = () => {
        overlay.remove();
    };

    closeButton.addEventListener("click", closeModal);

    // Klick außerhalb des Fensters schließt das Modal
    overlay.addEventListener("click", (event) => {
        if (event.target === overlay) {
            closeModal();
        }
    });

    // Modal zusammensetzen und anzeigen
    modal.appendChild(closeButton);
    overlay.appendChild(modal);
    document.body.appendChild(overlay);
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
    const playerName = prompt("Wie lautet dein Spielername?");

    if (!playerName || !playerName.trim()) {
        return;
    }

    createButton.disabled = true;
    showMessage("Partie wird erstellt ...");

    try {
        const result = await createGame(playerName.trim());

        saveLocalGame(result, playerName.trim());

        showMessage(
            `Partie erstellt! Dein Spielcode lautet: ${result.code}`
        );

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
// BESTEHENDER PARTIE BEITRETEN
// =========================================

joinButton.addEventListener("click", async () => {
    const code = gameCodeInput.value.trim().toUpperCase();

    if (!code) {
        showMessage("Bitte gib einen Spielcode ein.");
        return;
    }

    const playerName = prompt("Wie lautet dein Spielername?");

    if (!playerName || !playerName.trim()) {
        return;
    }

    joinButton.disabled = true;
    showMessage("Partie wird gesucht ...");

    try {
        const result = await joinGame(code, playerName.trim());

        saveLocalGame(result, playerName.trim());

        showMessage(
            `Du bist der Partie ${result.code} beigetreten!`
        );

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
// ANWENDUNG STARTEN
// =========================================

async function initializeApp() {
    try {
        await checkAPI();

        showMessage("Verbindung zum BLKOUT-Server hergestellt.");

    } catch (error) {
        showMessage(
            `Server nicht erreichbar: ${error.message}`
        );
    }
}

initializeApp();
