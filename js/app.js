import {
    checkAPI,
    createGame,
    joinGame,
    getGame
} from "./api.js";

import {
    loadGameData
} from "./data.js";

const STORAGE_KEY = "blkout_saved_games";
const ACTIVE_GAME_KEY = "blkout_active_game";

let gameData = null;
let lobbyTimer = null;
let lobbyLoading = false;

// =========================================
// LOKALE SPIELDATEN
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

    const index = savedGames.findIndex(
        game => game.code === entry.code
    );

    if (index >= 0) {
        savedGames[index] = entry;
    } else {
        savedGames.push(entry);
    }

    localStorage.setItem(STORAGE_KEY, JSON.stringify(savedGames));
}

function saveActiveGame(gameData, playerName) {
    const activeGame = {
        code: gameData.code,
        player: gameData.player,
        token: gameData.token,
        playerName
    };

    localStorage.setItem(
        ACTIVE_GAME_KEY,
        JSON.stringify(activeGame)
    );

    return activeGame;
}

// =========================================
// STATUSMELDUNGEN
// =========================================

function showMessage(message) {
    const output = document.getElementById("appMessage");

    if (output) {
        output.textContent = message;
    }
}

// =========================================
// SPIELERNAMEN ABFRAGEN
// =========================================

function showNameModal() {
    return new Promise(resolve => {
        const overlay = document.createElement("div");
        overlay.className = "modal-overlay";

        const modal = document.createElement("div");
        modal.className = "game-modal";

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

        const submitButton = document.createElement("button");
        submitButton.className = "btn modal-copy";
        submitButton.textContent = "Weiter";

        const cancelButton = document.createElement("button");
        cancelButton.className = "modal-close";
        cancelButton.textContent = "Abbrechen";

        let finished = false;

        function close(value) {
            if (finished) return;

            finished = true;
            overlay.remove();
            resolve(value);
        }

        function submit() {
            const name = input.value.trim();

            if (!name) {
                input.focus();
                input.placeholder = "Bitte einen Namen eingeben";
                return;
            }

            close(name);
        }

        submitButton.addEventListener("click", submit);
        cancelButton.addEventListener("click", () => close(null));

        input.addEventListener("keydown", event => {
            if (event.key === "Enter") submit();
            if (event.key === "Escape") close(null);
        });

        overlay.addEventListener("click", event => {
            if (event.target === overlay) close(null);
        });

        modal.append(
            heading,
            description,
            input,
            submitButton,
            cancelButton
        );

        overlay.appendChild(modal);
        document.body.appendChild(overlay);

        input.focus();
    });
}

// =========================================
// SPIELVORBEREITUNG EINLESEN
// =========================================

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
            "Die Spielvorbereitung konnte nicht gelesen werden. Bitte beginne erneut."
        );
    }

    if (!preparation || !forceSelection) {
        throw new Error(
            "Bitte wähle zuerst Spielmodus, Spielgröße, Force und Unit Cards aus."
        );
    }

    if (preparation.gameMode !== "multiplayer") {
        throw new Error(
            "Online-Partien sind derzeit nur im Multiplayer-Modus möglich."
        );
    }

    const groupCount = Number(preparation.groupCount);
    const unitIds = forceSelection.unitIds;

    if (
        !Number.isInteger(groupCount) ||
        groupCount < 1 ||
        groupCount > 20
    ) {
        throw new Error("Die Spielgröße ist ungültig.");
    }

    if (
        typeof forceSelection.forceId !== "string" ||
        !forceSelection.forceId.trim()
    ) {
        throw new Error("Es wurde keine gültige Force ausgewählt.");
    }

    if (
        !Array.isArray(unitIds) ||
        unitIds.length !== groupCount ||
        unitIds.some(id => typeof id !== "string" || !id.trim())
    ) {
        throw new Error(
            `Bitte wähle genau ${groupCount} Unit Cards aus.`
        );
    }

    if (new Set(unitIds).size !== unitIds.length) {
        throw new Error("Eine Unit Card wurde mehrfach ausgewählt.");
    }

    return {
        gameMode: "multiplayer",
        gameSize: preparation.gameSize,
        groupCount,
        forceId: forceSelection.forceId,
        unitIds
    };
}

// =========================================
// ELEMENTE ERSTELLEN
// =========================================

function makeElement(tag, className = "", text = "") {
    const element = document.createElement(tag);

    if (className) element.className = className;
    if (text !== undefined && text !== null) {
        element.textContent = text;
    }

    return element;
}

function makeButton(text, className, callback) {
    const button = makeElement("button", className, text);
    button.type = "button";
    button.addEventListener("click", callback);
    return button;
}

// =========================================
// LOBBY-KARTEN UND NAMEN
// =========================================

function findForce(forceId) {
    return gameData?.forces.find(
        force => force.id === forceId
    ) || null;
}

function findUnit(unitId) {
    for (const force of gameData?.forces || []) {
        const unit = force.units.find(
            entry => entry.id === unitId
        );

        if (unit) return unit;
    }

    return null;
}

function getForceImage(forceId) {
    const forceEntry = gameData?.catalog?.forces?.find(
        entry => entry.id === forceId
    );

    return forceEntry?.images?.front || null;
}

function getUnitImage(unitId) {
    for (const forceEntry of gameData?.catalog?.forces || []) {
        const force = gameData.forces.find(
            entry => entry.id === forceEntry.id
        );

        if (!force) continue;

        const unitIndex = force.units.findIndex(
            unit => unit.id === unitId
        );

        if (unitIndex < 0) continue;

        const unitPath = forceEntry.units[unitIndex];

        return gameData.catalog.unitImages?.[unitPath]?.front || null;
    }

    return null;
}

function addCardPreview(container, imagePath, name) {
    const card = makeElement("div", "lobby-card");

    if (imagePath) {
        const image = document.createElement("img");
        image.src = imagePath;
        image.alt = name;
        image.loading = "lazy";
        image.className = "lobby-card-image";

        image.addEventListener("error", () => {
            image.remove();
        });

        card.appendChild(image);
    }

    const label = makeElement("p", "lobby-card-name", name);
    card.appendChild(label);

    container.appendChild(card);
}

// =========================================
// SPIELER-AUFSTELLUNG ANZEIGEN
// =========================================

function renderPlayerSetup(container, playerKey, playerName, setup) {
    const section = makeElement("section", "panel lobby-player");
    const heading = makeElement(
        "h2",
        "",
        playerName || `Spieler ${playerKey}`
    );

    section.appendChild(heading);

    if (!setup) {
        section.appendChild(
            makeElement(
                "p",
                "lobby-waiting",
                "Noch keine Aufstellung übermittelt."
            )
        );

        container.appendChild(section);
        return;
    }

    const force = findForce(setup.forceId);

    section.appendChild(
        makeElement(
            "h3",
            "lobby-force-name",
            force?.name || setup.forceId
        )
    );

    const forceCards = makeElement("div", "lobby-card-list");

    addCardPreview(
        forceCards,
        getForceImage(setup.forceId),
        force?.name || setup.forceId
    );

    section.appendChild(forceCards);

    section.appendChild(
        makeElement(
            "h3",
            "lobby-unit-heading",
            `Unit Cards (${setup.unitIds?.length || 0})`
        )
    );

    const unitCards = makeElement("div", "lobby-card-list");

    for (const unitId of setup.unitIds || []) {
        const unit = findUnit(unitId);

        addCardPreview(
            unitCards,
            getUnitImage(unitId),
            unit?.name || unitId
        );
    }

    section.appendChild(unitCards);
    container.appendChild(section);
}

// =========================================
// LOBBY ANZEIGEN
// =========================================

function stopLobbyRefresh() {
    if (lobbyTimer) {
        clearInterval(lobbyTimer);
        lobbyTimer = null;
    }
}

function showLobbyShell(activeGame) {
    stopLobbyRefresh();

    const panels = [
        "modePanel",
        "sizePanel",
        "customSizePanel",
        "nextStepPanel",
        "forceSelectionPanel",
        "createPanel",
        "joinPanel"
    ];

    panels.forEach(id => {
        const element = document.getElementById(id);
        if (element) element.hidden = true;
    });

    let lobby = document.getElementById("gameLobby");

    if (!lobby) {
        lobby = makeElement("section", "game-lobby");
        lobby.id = "gameLobby";
        document.querySelector("main").appendChild(lobby);
    }

    lobby.replaceChildren();

    const heading = makeElement("h2", "", "BLKOUT Lobby");
    const intro = makeElement(
        "p",
        "lobby-intro",
        "Deine Partie wurde erstellt."
    );

    const codePanel = makeElement("div", "panel lobby-code-panel");
    codePanel.appendChild(
        makeElement("p", "lobby-code-label", "SPIELCODE")
    );

    codePanel.appendChild(
        makeElement("div", "lobby-game-code", activeGame.code)
    );

    const copyButton = makeButton(
        "Spielcode kopieren",
        "btn",
        async () => {
            try {
                await navigator.clipboard.writeText(activeGame.code);
                copyButton.textContent = "Spielcode kopiert!";
            } catch {
                copyButton.textContent =
                    `Spielcode: ${activeGame.code}`;
            }
        }
    );

    codePanel.appendChild(copyButton);

    const statusPanel = makeElement("div", "panel lobby-status-panel");
    statusPanel.id = "lobbyStatus";

    const playersContainer = makeElement("div", "lobby-players");
    playersContainer.id = "lobbyPlayers";

    const refreshButton = makeButton(
        "Lobby aktualisieren",
        "modal-close",
        () => refreshLobby(activeGame)
    );

    const leaveButton = makeButton(
        "Zur Startseite",
        "modal-close",
        () => {
            stopLobbyRefresh();
            localStorage.removeItem(ACTIVE_GAME_KEY);
            lobby.hidden = true;

            document.getElementById("modePanel").hidden = false;
            showMessage("Du kannst eine neue Partie vorbereiten.");
        }
    );

    lobby.append(
        heading,
        intro,
        codePanel,
        statusPanel,
        playersContainer,
        refreshButton,
        leaveButton
    );

    lobby.hidden = false;

    refreshLobby(activeGame);

    lobbyTimer = setInterval(
        () => refreshLobby(activeGame),
        3000
    );
}

// =========================================
// LOBBY VOM SERVER AKTUALISIEREN
// =========================================

async function refreshLobby(activeGame) {
    if (lobbyLoading) return;

    lobbyLoading = true;

    try {
        const game = await getGame(
            activeGame.code,
            activeGame.token
        );

        const statusPanel = document.getElementById("lobbyStatus");
        const playersContainer = document.getElementById("lobbyPlayers");

        if (!statusPanel || !playersContainer) return;

        const playerA = game.players?.A || "Spieler A";
        const playerB = game.players?.B || null;

        const setupA = game.state?.players?.A || null;
        const setupB = game.state?.players?.B || null;

        statusPanel.replaceChildren();

        if (playerB) {
            statusPanel.appendChild(
                makeElement(
                    "h3",
                    "lobby-ready",
                    "Beide Spieler sind beigetreten!"
                )
            );

            statusPanel.appendChild(
                makeElement(
                    "p",
                    "",
                    "Die Aufstellungen beider Spieler sind geladen."
                )
            );
        } else {
            statusPanel.appendChild(
                makeElement(
                    "h3",
                    "lobby-waiting",
                    "Warte auf Spieler B ..."
                )
            );

            statusPanel.appendChild(
                makeElement(
                    "p",
                    "",
                    "Teile den Spielcode mit deinem Mitspieler."
                )
            );
        }

        playersContainer.replaceChildren();

        renderPlayerSetup(
            playersContainer,
            "A",
            playerA,
            setupA
        );

        renderPlayerSetup(
            playersContainer,
            "B",
            playerB || "Spieler B – wartet noch",
            setupB
        );

    } catch (error) {
        const statusPanel = document.getElementById("lobbyStatus");

        if (statusPanel) {
            statusPanel.replaceChildren(
                makeElement(
                    "p",
                    "lobby-error",
                    `Verbindung zur Lobby fehlgeschlagen: ${error.message}`
                )
            );
        }
    } finally {
        lobbyLoading = false;
    }
}

// =========================================
// NEUE PARTIE ERSTELLEN
// =========================================

const createButton = document.getElementById("createGame");

createButton.addEventListener("click", async () => {
    const playerName = await showNameModal();

    if (!playerName) return;

    createButton.disabled = true;
    showMessage("Partie wird erstellt ...");

    try {
        const setup = getPreparedPlayerSetup();
        const result = await createGame(playerName, setup);

        saveLocalGame(result, playerName);

        const activeGame = saveActiveGame(result, playerName);

        showMessage(`Partie ${result.code} wurde erstellt.`);

        showLobbyShell(activeGame);

    } catch (error) {
        showMessage(`Fehler: ${error.message}`);
    } finally {
        createButton.disabled = false;
    }
});

// =========================================
// PARTIE BEITRETEN
// =========================================

const joinButton = document.getElementById("joinGame");
const gameCodeInput = document.getElementById("gameCode");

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

        const activeGame = saveActiveGame(result, playerName);

        gameCodeInput.value = "";

        showMessage(`Du bist der Partie ${result.code} beigetreten.`);

        showLobbyShell(activeGame);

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

createPanel.hidden = true;
joinPanel.hidden = true;

document.addEventListener("preparationReady", event => {
    localStorage.setItem(
        "blkout_preparation",
        JSON.stringify(event.detail)
    );
});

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

document.querySelectorAll(".size-option").forEach(button => {
    button.addEventListener("click", () => {
        const size = button.dataset.size;

        if (size === "custom") {
            sizePanel.hidden = true;
            customSizePanel.hidden = false;
            return;
        }

        const counts = {
            small: 1,
            medium: 2,
            large: 3
        };

        selectedGameSize = size;
        selectedGroupCount = counts[size];

        showPreparationSummary();
    });
});

document.getElementById("confirmCustomSize").addEventListener("click", () => {
    const count = Number(
        document.getElementById("customGroups").value
    );

    if (!Number.isInteger(count) || count < 1 || count > 20) {
        showMessage("Bitte gib eine Anzahl zwischen 1 und 20 ein.");
        return;
    }

    selectedGameSize = "custom";
    selectedGroupCount = count;

    showPreparationSummary();
});

document.getElementById("backToMode").addEventListener("click", () => {
    sizePanel.hidden = true;
    modePanel.hidden = false;
});

document.getElementById("backToSize").addEventListener("click", () => {
    customSizePanel.hidden = true;
    sizePanel.hidden = false;
});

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
}

// =========================================
// APP STARTEN
// =========================================

async function initializeApp() {
    try {
        await checkAPI();

        gameData = await loadGameData();

        const activeGame = localStorage.getItem(ACTIVE_GAME_KEY);

        if (activeGame) {
            try {
                showLobbyShell(JSON.parse(activeGame));
                return;
            } catch {
                localStorage.removeItem(ACTIVE_GAME_KEY);
            }
        }

        const forceCount = gameData.forces.length;

        const unitCount = gameData.forces.reduce(
            (total, force) => total + force.units.length,
            0
        );

        showMessage(
            `Verbindung erfolgreich! ${forceCount} Forces und ${unitCount} Unit Cards geladen.`
        );

    } catch (error) {
        showMessage(`Fehler beim Start: ${error.message}`);
    }
}

initializeApp();
