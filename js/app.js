import {
    checkAPI,
    createGame,
    joinGame,
    getGame
} from "./api.js";

import { loadGameData } from "./data.js";

const STORAGE_KEY = "blkout_saved_games";
const ACTIVE_GAME_KEY = "blkout_active_game";

let gameData = null;
let keywordCatalog = [];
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

    const index = savedGames.findIndex(game => game.code === entry.code);

    if (index >= 0) savedGames[index] = entry;
    else savedGames.push(entry);

    localStorage.setItem(STORAGE_KEY, JSON.stringify(savedGames));
}

function saveActiveGame(gameData, playerName) {
    const activeGame = {
        code: gameData.code,
        player: gameData.player,
        token: gameData.token,
        playerName
    };

    localStorage.setItem(ACTIVE_GAME_KEY, JSON.stringify(activeGame));
    return activeGame;
}

// =========================================
// STATUSMELDUNGEN
// =========================================

function showMessage(message) {
    const output = document.getElementById("appMessage");
    if (output) output.textContent = message;
}

// =========================================
// ELEMENTE ERSTELLEN
// =========================================

function makeElement(tag, className = "", text = "") {
    const element = document.createElement(tag);

    if (className) element.className = className;
    if (text !== undefined && text !== null) element.textContent = text;

    return element;
}

function makeButton(text, className, callback) {
    const button = makeElement("button", className, text);
    button.type = "button";
    button.addEventListener("click", callback);
    return button;
}

// =========================================
// SPIELERNAMEN ABFRAGEN
// =========================================

function showNameModal() {
    return new Promise(resolve => {
        const overlay = makeElement("div", "modal-overlay");
        const modal = makeElement("div", "game-modal");

        const heading = makeElement("h2", "", "Spielername");
        const description = makeElement("p", "", "Wie lautet dein Spielername?");

        const input = makeElement("input", "modal-name-input");
        input.type = "text";
        input.placeholder = "Spielernamen eingeben";
        input.maxLength = 30;
        input.autocomplete = "nickname";

        const submitButton = makeButton("Weiter", "btn modal-copy", submit);
        const cancelButton = makeButton("Abbrechen", "modal-close", () => close(null));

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

        input.addEventListener("keydown", event => {
            if (event.key === "Enter") submit();
            if (event.key === "Escape") close(null);
        });

        overlay.addEventListener("click", event => {
            if (event.target === overlay) close(null);
        });

        modal.append(heading, description, input, submitButton, cancelButton);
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
        preparation = JSON.parse(localStorage.getItem("blkout_preparation"));
        forceSelection = JSON.parse(localStorage.getItem("blkout_prepared_force"));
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
        throw new Error("Online-Partien sind derzeit nur im Multiplayer-Modus möglich.");
    }

    const groupCount = Number(preparation.groupCount);
    const unitIds = forceSelection.unitIds;

    if (!Number.isInteger(groupCount) || groupCount < 1 || groupCount > 20) {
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
        throw new Error(`Bitte wähle genau ${groupCount} Unit Cards aus.`);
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
// KARTEN UND NAMEN FINDEN
// =========================================

function findForce(forceId) {
    return gameData?.forces.find(force => force.id === forceId) || null;
}

function getForceCard(forceId) {
    const force = findForce(forceId);
    const forceEntry = gameData?.catalog?.forces?.find(entry => entry.id === forceId);

    if (!force || !forceEntry) return null;

    return {
        ...force,
        images: forceEntry.images || {}
    };
}

function getUnitCard(unitId) {
    for (const forceEntry of gameData?.catalog?.forces || []) {
        const force = gameData.forces.find(entry => entry.id === forceEntry.id);
        if (!force) continue;

        const unitIndex = force.units.findIndex(unit => unit.id === unitId);
        if (unitIndex < 0) continue;

        const unitPath = forceEntry.units[unitIndex];
        const unit = force.units[unitIndex];
        const images = gameData.catalog.unitImages?.[unitPath] || {};

        return { ...unit, images };
    }

    return null;
}

// =========================================
// KEYWORD-KATALOG
// =========================================

async function loadKeywordCatalog() {
    try {
        const response = await fetch("./catalog/keywords.json");
        if (!response.ok) throw new Error(`HTTP ${response.status}`);

        const data = await response.json();
        keywordCatalog = Array.isArray(data.keywords) ? data.keywords : [];
    } catch (error) {
        console.warn("Keyword-Katalog konnte nicht geladen werden:", error);
        keywordCatalog = [];
    }
}

function normalizeKeyword(value) {
    return String(value)
        .trim()
        .toLowerCase()
        .replace(/\s*\([^)]*\)\s*$/, "")
        .replace(/\s+/g, " ");
}

function formatKeywordName(value) {
    return String(value).trim().replace(/\s*\([^)]*\)\s*$/, " (X)");
}

function findKeywordDefinition(name) {
    const normalized = normalizeKeyword(name);

    return keywordCatalog.find(keyword =>
        normalizeKeyword(keyword.name) === normalized ||
        normalizeKeyword(keyword.id) === normalized
    ) || null;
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

function collectForceKeywords(force) {
    const found = new Map();

    if (!Array.isArray(force.armory)) return [];

    force.armory.forEach(weapon => {
        if (Array.isArray(weapon.keywords)) {
            weapon.keywords.forEach(value => addKeyword(found, value));
        }
    });

    return Array.from(found.values());
}

function collectUnitKeywords(card) {
    const found = new Map();

    function scan(value) {
        if (!value || typeof value !== "object") return;

        if (Array.isArray(value)) {
            value.forEach(scan);
            return;
        }

        Object.entries(value).forEach(([key, child]) => {
            if ((key === "keywords" || key === "abilities") && Array.isArray(child)) {
                child.forEach(item => {
                    if (typeof item === "string") addKeyword(found, item);
                    else scan(item);
                });
            } else if (child && typeof child === "object") {
                scan(child);
            }
        });
    }

    scan(card);
    return Array.from(found.values());
}

// =========================================
// KEYWORD-ERKLÄRUNGEN ANZEIGEN
// =========================================

function renderKeywordSection(modal, card, isForceCard = false) {
    const keywords = isForceCard
        ? collectForceKeywords(card)
        : collectUnitKeywords(card);

    if (!keywords.length) return;

    const definitions = keywords.filter(item => {
        const definition = item.definition;

        return definition &&
            typeof definition.rule === "string" &&
            definition.rule.trim() &&
            definition.definitionStatus !== "pending" &&
            definition.rule.trim().toLowerCase() !== "keyword";
    });

    const section = makeElement("section", "keyword-section");
    section.append(makeElement("h3", "keyword-heading", "Keywords"));

    const list = makeElement("div", "keyword-list");
    const explanationPanel = makeElement("div", "keyword-explanations");
    explanationPanel.hidden = true;

    function toggleExplanations() {
        if (!explanationPanel.children.length) return;
        explanationPanel.hidden = !explanationPanel.hidden;
    }

    keywords.forEach(item => {
        const term = makeElement("span", "keyword-term", item.name);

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

        list.append(term);
    });

    definitions.forEach(item => {
        const entry = makeElement("article", "keyword-explanation");
        const name = makeElement("h4", "keyword-explanation-name", item.name);
        const text = makeElement("p", "keyword-explanation-text", item.definition.rule);

        name.style.display = "inline";
        name.style.margin = "0 6px 0 0";
        text.style.display = "inline";

        entry.append(name, text);
        explanationPanel.append(entry);
    });

    section.append(list);
    modal.append(section);

    if (explanationPanel.children.length) {
        modal.append(explanationPanel);
    }
}

// =========================================
// KARTEN-MODAL MIT VORDER- UND RÜCKSEITE
// =========================================

function showLobbyCardModal(card, isForceCard = false) {
    if (!card?.images?.front) return;

    // Nur ein Kartenmodal gleichzeitig.
    document.querySelector(".lobby-card-modal-overlay")?.remove();

    const overlay = makeElement("div", "modal-overlay lobby-card-modal-overlay");
    const modal = makeElement("div", "game-modal card-modal");

    const heading = makeElement("h2", "", card.name || "Karte");

    const closeButton = makeButton("×", "modal-x-close", () => closeModal());
    closeButton.setAttribute("aria-label", "Schließen");

    const header = makeElement("div", "card-modal-header");
    header.append(heading, closeButton);
    modal.append(header);

    const imageWrapper = makeElement("div", "zoom-card-wrapper");
    const image = document.createElement("img");

    image.src = card.images.front;
    image.alt = `${card.name} Vorderseite`;
    image.className = isForceCard
        ? "zoom-card-image force-card-zoom-image"
        : "zoom-card-image";
    image.draggable = false;

    imageWrapper.append(image);
    modal.append(imageWrapper);

    let currentSide = "front";
    let startX = null;
    let startY = null;
    let closed = false;

    function closeModal() {
        if (closed) return;
        closed = true;

        overlay.remove();
        document.removeEventListener("keydown", handleEscape);
        observer.disconnect();
    }

    function changeSide() {
        const nextSide = currentSide === "front" ? "back" : "front";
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

        const dx = event.clientX - startX;
        const dy = event.clientY - startY;

        if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.2) {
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

    overlay.append(modal);
    document.body.append(overlay);

    overlay.addEventListener("click", event => {
        if (event.target === overlay) closeModal();
    });

    function handleEscape(event) {
        if (event.key === "Escape") closeModal();
    }

    document.addEventListener("keydown", handleEscape);

    // Entfernt den Escape-Listener auch dann, wenn das Modal anderweitig
    // aus dem DOM entfernt wird.
    const observer = new MutationObserver(() => {
        if (!document.body.contains(overlay)) {
            document.removeEventListener("keydown", handleEscape);
            observer.disconnect();
        }
    });

    observer.observe(document.body, {
        childList: true,
        subtree: true
    });
}

// =========================================
// KARTENVORSCHAU IN DER LOBBY
// =========================================

function addCardPreview(container, cardData, name, isForceCard = false) {
    const card = makeElement("div", "lobby-card");

    if (cardData?.images?.front) {
        const image = document.createElement("img");

        image.src = cardData.images.front;
        image.alt = `${name} Vorderseite`;
        image.loading = "lazy";
        image.className = "lobby-card-image";
        image.style.cursor = "zoom-in";

        image.addEventListener("click", () => {
            showLobbyCardModal(cardData, isForceCard);
        });

        image.addEventListener("error", () => image.remove());

        card.appendChild(image);

        const hint = makeElement("p", "card-image-hint", "Click picture for details");

        hint.style.margin = "5px 0 0";
        hint.style.fontSize = "11px";
        hint.style.lineHeight = "1.3";
        hint.style.color = "var(--text-muted)";
        hint.style.textAlign = "center";

        card.appendChild(hint);
    }

    card.appendChild(makeElement("p", "lobby-card-name", name));
    container.appendChild(card);
}

// =========================================
// SPIELER-AUFSTELLUNG ANZEIGEN
// =========================================

function renderPlayerSetup(container, playerKey, playerName, setup) {
    const section = makeElement("section", "panel lobby-player");

    section.appendChild(
        makeElement("h2", "", playerName || `Spieler ${playerKey}`)
    );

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
        makeElement("h3", "lobby-force-name", force?.name || setup.forceId)
    );

    const forceCards = makeElement("div", "lobby-card-list");

    addCardPreview(
        forceCards,
        getForceCard(setup.forceId),
        force?.name || setup.forceId,
        true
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
        const unit = getUnitCard(unitId);

        addCardPreview(
            unitCards,
            unit,
            unit?.name || unitId
        );
    }

    section.appendChild(unitCards);
    container.appendChild(section);
}

// =========================================
// LOBBY AKTUALISIERUNG STOPPEN
// =========================================

function stopLobbyRefresh() {
    if (lobbyTimer) {
        clearInterval(lobbyTimer);
        lobbyTimer = null;
    }
}

// =========================================
// LOBBY ANZEIGEN
// =========================================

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
    const intro = makeElement("p", "lobby-intro", "Deine Partie wurde erstellt.");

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
                copyButton.textContent = `Spielcode: ${activeGame.code}`;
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
        const game = await getGame(activeGame.code, activeGame.token);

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

        renderPlayerSetup(playersContainer, "A", playerA, setupA);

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
    const count = Number(document.getElementById("customGroups").value);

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
        await loadKeywordCatalog();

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
