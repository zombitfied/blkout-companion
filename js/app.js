
import {
    checkAPI,
    createGame,
    joinGame
} from "./api.js";

const STORAGE_KEY = "blkout_saved_games";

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

// Statusmeldung anzeigen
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

// Buttons
const createButton = document.getElementById("createGame");
const joinButton = document.getElementById("joinGame");
const gameCodeInput = document.getElementById("gameCode");

// Neue Partie erstellen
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

        alert(
            `Deine Partie wurde erstellt!\n\n` +
            `Spielcode: ${result.code}\n\n` +
            `Du bist Spieler ${result.player}.\n\n` +
            `Teile den Spielcode mit deinem Mitspieler.`
        );

    } catch (error) {
        showMessage(`Fehler: ${error.message}`);
    } finally {
        createButton.disabled = false;
    }
});

// Einer Partie beitreten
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

        alert(
            `Beitritt erfolgreich!\n\n` +
            `Spielcode: ${result.code}\n\n` +
            `Du bist Spieler ${result.player}.`
        );

        gameCodeInput.value = "";

    } catch (error) {
        showMessage(`Fehler: ${error.message}`);
    } finally {
        joinButton.disabled = false;
    }
});

// Verbindung beim Start prüfen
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

