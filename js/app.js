import {
    checkAPI,
    createGame,
    joinGame,
    getGame,
    saveGameState,
    endTurn
} from "./api.js";

import { loadGameData } from "./data.js";

const STORAGE_KEY = "blkout_saved_games";
const ACTIVE_GAME_KEY = "blkout_active_game";
const API_URL = "https://blkout-api.zombierfied.workers.dev";

let gameData = null;
let keywordCatalog = [];
let lobbyTimer = null;
let lobbyLoading = false;
let activeLobbyTab = "own";
let activeGameplayTab = "state";

let scenarioDraftId = null;
let scenarioDraftSpecial = null;
let scenarioViewedId = null;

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
        image.className = isForceCard
            ? "lobby-card-image lobby-force-card-image"
            : "lobby-card-image lobby-unit-card-image";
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
// SZENARIEN
// =========================================

const SCENARIOS = [
    {
        id: "dockyard_assault",
        name: "Dockyard Assault",
        source: "Grundregelwerk",
        summary: "2x2 ft · 2 Hardpoints · 2 Points of Interest",
        sections: [
            ["Aufstellung", "Platziert 2 Points of Interest jeweils 6 Zoll von den Nicht-Deployment-Tischkanten und 12 Zoll von einer Deployment Edge entfernt. Bei größeren Tischen kommen je zusätzlichem Fuß 6 Zoll hinzu. Die Spieler platzieren abwechselnd je einen Hardpoint. Dieser muss mindestens 6 Zoll von POIs, Tischkante und anderem Hardpoint entfernt sein."],
            ["Deployment", "Beide Spieler würfeln einen D10; bei Gleichstand wird wiederholt. Der höhere Wurf wählt zuerst die Deployment Edge und ist Attacker. Der andere Spieler ist Defender und erhält die gegenüberliegende Kante. Der Attacker darf seine Modelle bis zu 2 Zoll auf den Tisch stellen, danach der Defender. Der Attacker aktiviert in Runde 1 zuerst."],
            ["Wertung & Sieg", "Je 1 Overrun Point für jede zerstörte gegnerische Unit und wenn man mehr Points of Interest als der Gegner gelockt hat. Ein POI ist gelockt, wenn ein eigenes Modell Sichtlinie hat und innerhalb von 4 Zoll steht, ohne gegnerisches Modell innerhalb von 6 Zoll. Nach dem Initiativewurf gewinnt ein Spieler sofort bei mindestens 2 Punkten Vorsprung. Sonst endet das Spiel nach Runde 5; die meisten Punkte gewinnen."],
            ["Sonderregeln – Key Terrain", "Ein Modell kann einen Hardpoint mit einer Action in Base-to-Base sichern; der Hardpoint wird danach vom Tisch entfernt. Wer mindestens einen Hardpoint gesichert hat, erhält +1D10 auf Initiative."],
            ["Sonderregeln – Inside Job", "Der Attacker darf beim Aufstellen einer Unit 1 Control Point ausgeben, um diese Unit bis zu 4 Zoll auf dem Tisch zu platzieren."]
        ]
    },
    {
        id: "server_defense",
        name: "Server Defense",
        source: "Grundregelwerk",
        summary: "2x2 ft · 2 Hardpoints · 3 Points of Interest",
        sections: [
            ["Aufstellung", "Platziert 3 Points of Interest jeweils 6 Zoll von den Nicht-Deployment-Tischkanten und voneinander sowie 12 Zoll von einer Deployment Edge entfernt. Bei größeren Tischen kommen je zusätzlichem Fuß 6 Zoll hinzu. Hardpoints werden wie bei Dockyard Assault abwechselnd platziert: mindestens 6 Zoll Abstand zu POIs, Tischkante und anderem Hardpoint."],
            ["Deployment", "Wie bei Dockyard Assault: Beide würfeln einen D10. Der höhere Wurf wird Attacker, wählt zuerst die Deployment Edge und stellt zuerst bis zu 2 Zoll auf den Tisch. Danach stellt der Defender auf. Der Attacker aktiviert in Runde 1 zuerst."],
            ["Wertung & Sieg", "Je 1 Overrun Point für jede zerstörte gegnerische Unit und zusätzlich 1 Punkt pro Runde für jeden eigenen gelockten POI. Diese Punkte bleiben zwischen den Runden erhalten. Ein POI kann mit 3 Successes in einer Shoot Action zerstört werden und kann danach nicht mehr gelockt werden. Ab 3 Punkten Vorsprung nach dem Initiativewurf gewinnt ein Spieler sofort; sonst gewinnt nach Runde 5 der Spieler mit den meisten Punkten."],
            ["Hardpoints", "Ein gesicherter Hardpoint kann für +1D10 auf den Initiativewurf eingesetzt werden oder ausgegeben werden, um beim Lockdown eines POI einen gegnerischen Blocker zu ignorieren."],
            ["Defender – Alerted", "Der Defender darf beim Aufstellen einer Unit 1 Control Point ausgeben, um diese Unit bis zu 4 Zoll auf dem Tisch zu platzieren."]
        ]
    },
    {
        id: "hvt_evac",
        name: "HVT EVAC",
        source: "Grundregelwerk",
        summary: "2x2 ft · 2 Hardpoints · 4 Points of Interest",
        sections: [
            ["Aufstellung", "Platziert je einen Point of Interest in die Mitte jedes Tischquadranten. Die Spieler platzieren abwechselnd je einen Hardpoint. Dieser muss mindestens 6 Zoll von POIs, Tischkante und anderem Hardpoint entfernt sein."],
            ["Deployment", "Beide Spieler würfeln einen D10; bei Gleichstand wird wiederholt. Der höhere Wurf wählt zuerst eine Deployment Edge und stellt seine Modelle innerhalb von 2 Zoll davon auf. Danach stellt der andere Spieler auf. Der Gewinner aktiviert in Runde 1 zuerst."],
            ["Wertung & Sieg", "Je 1 Overrun Point für jede zerstörte gegnerische Unit und wenn man mehr POIs als der Gegner gelockt hat. Lockdown: eigenes Modell mit Sichtlinie innerhalb von 4 Zoll, kein gegnerisches Modell innerhalb von 6 Zoll. Ab 2 Punkten Vorsprung nach dem Initiativewurf gewinnt ein Spieler sofort; sonst gewinnt nach Runde 5 der Spieler mit den meisten Punkten."],
            ["Come With Me!", "Nach dem Messen der Overrun Points darf ein Infantry Model in Base-to-Base mit einem POI einen Engaged Token erhalten und sowohl das Modell als auch den POI bis zu 2 Zoll bewegen. Ein POI darf nur einmal pro Operations bewegt werden."],
            ["Drone Swarms", "Ein Modell kann einen Hardpoint mit einer Action in Base-to-Base sichern; der Hardpoint wird entfernt. Ein gesicherter Hardpoint kann ausgegeben werden, um irgendwo auf dem Tisch einen 25-mm-Token zu platzieren. Alle Infantry-Modelle innerhalb von 2 Zoll führen einen Armor Check aus und erleiden 1 Damage pro D10, der unter ihrem Armor-Wert liegt."]
        ]
    },
    {
        id: "zero_day",
        name: "Zero Day",
        source: "Grundregelwerk",
        summary: "3x3 ft · keine Hardpoints · 4 Points of Interest",
        sections: [
            ["Aufstellung", "Platziert 4 Points of Interest, je einen in der Mitte jedes Tischquadranten. Es werden keine Hardpoints verwendet."],
            ["Deployment", "Beide Spieler würfeln einen D10; bei Gleichstand wird wiederholt. Der höhere Wurf wählt zuerst eine Deployment Edge und stellt seine Modelle innerhalb von 2 Zoll davon auf. Danach stellt der andere Spieler auf. Der Gewinner aktiviert in Runde 1 zuerst."],
            ["Wertung & Sieg", "Je 1 Overrun Point für jede zerstörte gegnerische Unit und wenn man mehr POIs gesichert hat. Ein Modell sichert einen POI mit einer Action in Base-to-Base. Der Gegner kann einen bereits gesicherten POI ebenfalls sichern; dadurch wird er für den bisherigen Besitzer wieder ungesichert. Ab 2 Punkten Vorsprung nach dem Initiativewurf gewinnt ein Spieler sofort; sonst gewinnt nach Runde 5 der Spieler mit den meisten Punkten."],
            ["Jacked In", "Nur ein Modell mit Data Spike darf einen POI sichern. Ein Grunt darf einen POI nur sichern, wenn dafür einer seiner Combat Loads eingesetzt wird."],
            ["Drop In", "Wer 2 POIs gesichert hat, darf statt einer Activation 3 Control Points ausgeben, um eine Duster Unit innerhalb von 4 Zoll der eigenen Deployment Edge aufzustellen. Die Duster Unit erhält einen Activation Marker, wird der Group hinzugefügt und kommt unter die eigene Kontrolle."]
        ]
    },
    {
        id: "matched_play",
        name: "Matched Play Scenario",
        source: "Supplemental Packet",
        summary: "2x2 ft bis 3x3 ft · 2 Hardpoints · Quadrantenwertung",
        sections: [
            ["Aufstellung", "Die Spieler platzieren abwechselnd 2 Hardpoints. Jeder Hardpoint muss mehr als 4 Zoll von einer Tischkante und einem anderen Hardpoint entfernt sein. Die Quadranten beginnen 6 Zoll von der Kante bei einem 2x2-ft-Tisch beziehungsweise 8 Zoll bei einem 3x3-ft-Tisch."],
            ["Deployment", "Nach dem Platzieren der Hardpoints würfeln beide Spieler einen D10; Gleichstände werden wiederholt. Der höhere Wurf stellt seine Modelle innerhalb von 4 Zoll einer Tischkante auf, danach stellt der Gegner an der gegenüberliegenden Kante auf. Bis zu eine Unit darf zunächst außerhalb des Tisches bleiben und später infiltrieren. Der Spieler, der zuerst aufgestellt hat, hat in Runde 1 die Initiative."],
            ["Wertung", "Je 1 Punkt für jede zerstörte gegnerische Unit. Am Spielende würfeln Units, bei denen mehr als 50 % ihrer Modelle zerstört wurden, einen D10: Bei 6+ zählen sie als zerstört. Zusätzlich gibt es 2 Punkte für jeden kontrollierten Quadranten am Ende von Runde 3 und Runde 5."],
            ["Quadranten kontrollieren", "Der Spieler mit mehr Modellen, die sich vollständig innerhalb eines Quadranten befinden, kontrolliert ihn. Modelle mit Damage Track zählen entsprechend ihrer gesamten Damage-Track-Anzahl als mehrere Modelle."],
            ["Sieg & Infiltration", "Nach Runde 5 gewinnt der Spieler mit den meisten Punkten. Eine infiltrierende Unit beginnt ihre Activation außerhalb des Tisches und bewegt sich mit ihrer Reposition von der eigenen Deployment Edge auf den Tisch. Danach darf sie eine Action ausführen und kann wegen dieser Bewegung durch Overwatch reagiert werden."]
        ]
    }
];

const MATCHED_SPECIAL_RULES = [
    {
        id: "dome_shields",
        name: "Dome Shields",
        rule: "Modelle innerhalb von 4 Zoll um einen Hardpoint dürfen durch Shoot Actions und Reactions niemals mit mehr als 1D10 angegriffen werden und erleiden keinen Damage durch Blast Weapons."
    },
    {
        id: "scrambling",
        name: "Scrambling",
        rule: "Der Hardpoint wird als Jammer mit 8 Zoll Reichweite behandelt. AI- und Powered-Modelle dürfen innerhalb von 8 Zoll um einen Hardpoint bei einem Skill Check niemals mehr als 1D10 würfeln."
    },
    {
        id: "drone_swarms",
        name: "Drone Swarms",
        rule: "Ein Modell in Base-to-Base mit einem Hardpoint kann seine Action verwenden, um einen Drone Swarm anzufordern. Entferne danach den Hardpoint. Platziere einen 25-mm-Marker an beliebiger Stelle auf dem Tisch. Modelle innerhalb von 2 Zoll um den Marker müssen einen Armor Check durchführen und erleiden 1 Damage pro fehlgeschlagenem D10."
    }
];

// =========================================
// SZENARIO-AKTIONEN MIT DEM SERVER
// =========================================

async function sendScenarioAction(activeGame, endpoint, payload = {}) {
    const response = await fetch(
        `${API_URL}/api/games/${encodeURIComponent(activeGame.code)}/${endpoint}`,
        {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${activeGame.token}`
            },
            body: JSON.stringify(payload)
        }
    );

    let result;

    try {
        result = await response.json();
    } catch {
        throw new Error(`Ungültige Serverantwort (HTTP ${response.status})`);
    }

    if (!response.ok) {
        throw new Error(result.error || result.message || `HTTP ${response.status}`);
    }

    return result;
}

// =========================================
// SPIELANSICHT UND SPIELSTAND
// =========================================

function gameplayStartedLocally(activeGame) {
    return localStorage.getItem(`blkout_started_${activeGame.code}`) === "true";
}

async function saveGameplay(activeGame, gameplay) {
    return saveGameState(activeGame.code, activeGame.token, { gameplay });
}

async function finishTurn(activeGame) {
    return endTurn(activeGame.code, activeGame.token);
}

function renderGameplayPanel(container, game, activeGame) {
    const playerKey = game.yourPlayer || activeGame.player;
    const opponentKey = playerKey === "A" ? "B" : "A";
    const ownSetup = game.state?.players?.[playerKey] || null;
    const opponentSetup = game.state?.players?.[opponentKey] || null;
    const ownName = game.players?.[playerKey] || `Spieler ${playerKey}`;
    const opponentName = game.players?.[opponentKey] || `Spieler ${opponentKey}`;
    const gameplay = game.state?.gameplay || {};
    const points = gameplay.victoryPoints || { A: 0, B: 0 };
    const isYourTurn = game.activePlayer === playerKey;

    const shell = makeElement("section", "gameplay-shell");
    const tabs = makeElement("nav", "lobby-tabs gameplay-tabs");
    const content = makeElement("div", "gameplay-content");
    const tabItems = [
        { id: "state", label: "Spielstand" },
        { id: "forces", label: "Forces" },
        { id: "scenario", label: "Szenario" }
    ];

    function renderSelectedTab() {
        tabs.replaceChildren();
        tabItems.forEach(tab => {
            const button = makeButton(
                tab.label,
                `lobby-tab${activeGameplayTab === tab.id ? " active" : ""}`,
                async () => {
                    activeGameplayTab = tab.id;

                    // Beim Wechsel zum Spielstand immer den aktuellen
                    // Serverstand laden, damit Zugwechsel erkannt werden.
                    if (tab.id === "state") {
                        button.disabled = true;
                        try {
                            await refreshLobby(activeGame);
                        } finally {
                            button.disabled = false;
                        }
                    } else {
                        renderSelectedTab();
                    }
                }
            );
            button.setAttribute("aria-pressed", String(activeGameplayTab === tab.id));
            tabs.appendChild(button);
        });

        content.replaceChildren();

        if (activeGameplayTab === "state") {
            const panel = makeElement("section", "panel gameplay-panel");
            panel.appendChild(makeElement("h2", "", "Spielstand"));
            panel.appendChild(makeElement("div", "gameplay-round", `Runde ${game.round || 1}`));
            panel.appendChild(makeElement(
                "p",
                isYourTurn ? "gameplay-turn own-turn" : "gameplay-turn opponent-turn",
                isYourTurn ? "Du bist am Zug." : `${game.players?.[game.activePlayer] || "Gegner"} ist am Zug.`
            ));

            const scoreGrid = makeElement("div", "gameplay-score-grid");
            for (const key of ["A", "B"]) {
                const card = makeElement("div", `gameplay-score-card${key === playerKey ? " is-own-score" : ""}`);
                card.append(
                    makeElement("div", "gameplay-score-name", game.players?.[key] || `Spieler ${key}`),
                    makeElement("div", "gameplay-score-value", String(Math.max(0, Number(points[key]) || 0)))
                );
                scoreGrid.appendChild(card);
            }
            panel.appendChild(scoreGrid);

            const controls = makeElement("div", "gameplay-score-controls");
            controls.appendChild(makeElement("p", "", "Victory Points – deine Punkte"));
            const buttons = makeElement("div", "gameplay-score-buttons");
            const current = Math.max(0, Number(points[playerKey]) || 0);
            const minus = makeButton("−", "gameplay-score-button", () => changeScore(-1));
            const plus = makeButton("+", "gameplay-score-button", () => changeScore(1));
            minus.disabled = !isYourTurn || current <= 0;
            plus.disabled = !isYourTurn;
            buttons.append(minus, plus);
            controls.appendChild(buttons);
            panel.appendChild(controls);

            async function changeScore(delta) {
                minus.disabled = true;
                plus.disabled = true;
                const next = {
                    ...gameplay,
                    victoryPoints: {
                        A: Math.max(0, Number(points.A) || 0),
                        B: Math.max(0, Number(points.B) || 0)
                    }
                };
                next.victoryPoints[playerKey] = Math.max(0, current + delta);
                try {
                    await saveGameplay(activeGame, next);
                    await refreshLobby(activeGame);
                } catch (error) {
                    showMessage(`Punkte konnten nicht gespeichert werden: ${error.message}`);
                    minus.disabled = false;
                    plus.disabled = false;
                }
            }

            const endButton = makeButton(
                isYourTurn ? "Zug beenden" : "Warte auf deinen Zug",
                "btn gameplay-end-turn",
                async () => {
                    endButton.disabled = true;
                    try {
                        await finishTurn(activeGame);
                        await refreshLobby(activeGame);
                    } catch (error) {
                        showMessage(`Zug konnte nicht beendet werden: ${error.message}`);
                        endButton.disabled = false;
                    }
                }
            );
            endButton.disabled = !isYourTurn;
            panel.appendChild(endButton);

            const refresh = makeButton("Aktualisieren", "modal-close gameplay-refresh", async () => {
                refresh.disabled = true;
                try { await refreshLobby(activeGame); }
                finally { refresh.disabled = false; }
            });
            panel.appendChild(refresh);
            panel.appendChild(makeElement("p", "gameplay-note", "Änderungen werden beim Speichern an den Server übertragen. Der andere Spieler sieht sie nach manuellem Aktualisieren."));
            content.appendChild(panel);
        } else if (activeGameplayTab === "forces") {
            const heading = makeElement("h2", "gameplay-section-heading", "Forces");
            content.appendChild(heading);
            renderPlayerSetup(content, playerKey, `Deine Force – ${ownName}`, ownSetup);
            renderPlayerSetup(content, opponentKey, `Gegnerische Force – ${opponentName}`, opponentSetup);
        } else {
            const panel = makeElement("section", "panel gameplay-panel gameplay-scenario-panel");
            const selected = SCENARIOS.find(item => item.id === game.state?.scenario?.id);
            if (selected) {
                showScenarioDetails(panel, selected, game.state?.scenario?.specialRuleId || null);
            } else {
                panel.appendChild(makeElement("p", "", "Noch kein Szenario ausgewählt."));
            }
            content.appendChild(panel);
        }
    }

    renderSelectedTab();
    shell.append(tabs, content);
    container.replaceChildren(shell);
}

// =========================================
// SZENARIODETAILS ANZEIGEN
// =========================================

function showScenarioDetails(container, scenario, specialRuleId = null) {
    container.replaceChildren();

    container.appendChild(makeElement("h3", "", scenario.name));

    container.appendChild(
        makeElement(
            "p",
            "scenario-source",
            `${scenario.source} · ${scenario.summary}`
        )
    );

    scenario.sections.forEach(([heading, body]) => {
        const section = makeElement("div", "scenario-rule");

        section.append(
            makeElement("h4", "", heading),
            makeElement("p", "", body)
        );

        container.appendChild(section);
    });

    if (scenario.id === "matched_play") {
        container.appendChild(
            makeElement("h3", "", "Wählbare Sonderregeln")
        );

        MATCHED_SPECIAL_RULES.forEach(rule => {
            const article = makeElement("div", "scenario-rule");

            article.append(
                makeElement("h4", "", rule.name),
                makeElement("p", "", rule.rule)
            );

            if (rule.id === specialRuleId) {
                article.style.borderColor = "var(--accent, #d95f45)";
                article.appendChild(
                    makeElement(
                        "p",
                        "scenario-selected-label",
                        "Für diese Partie ausgewählt"
                    )
                );
            }

            container.appendChild(article);
        });
    }
}

// =========================================
// SZENARIOAUSWAHL UND BESTÄTIGUNG
// =========================================

function renderScenarioPanel(container, game, activeGame) {
    if (!game.players?.B) return;

    const player = game.yourPlayer || activeGame.player;
    const isCreator = player === "A";
    const current = game.state?.scenario || null;

    const selected = current
        ? SCENARIOS.find(item => item.id === current.id)
        : null;

    const panel = makeElement("section", "panel scenario-panel");

    panel.appendChild(makeElement("h2", "", "Szenarioauswahl"));

    panel.appendChild(
        makeElement(
            "p",
            "lobby-intro",
            isCreator
                ? "Du bist Spieler A und bestimmst das Szenario. Spieler B muss deine Auswahl anschließend bestätigen."
                : "Spieler A wählt das Szenario. Du kannst alle Regeln einsehen und musst die Auswahl bestätigen."
        )
    );

    const details = makeElement("div", "scenario-details");

    if (isCreator) {
        const choices = makeElement("div", "scenario-choice-list");

        let draftId = scenarioDraftId || current?.id || "";
        let draftSpecial = scenarioDraftSpecial || current?.specialRuleId || "";

        const specialWrap = makeElement("div", "scenario-special-choice");

        SCENARIOS.forEach(scenario => {
            const button = makeButton(
                scenario.name,
                "modal-close scenario-choice",
                () => {
                    draftId = scenario.id;
                    scenarioDraftId = draftId;

                    choices.querySelectorAll("button").forEach(item => {
                        item.classList.remove("active");
                    });

                    button.classList.add("active");

                    specialWrap.hidden = scenario.id !== "matched_play";

                    showScenarioDetails(
                        details,
                        scenario,
                        draftSpecial
                    );
                }
            );

            button.classList.toggle("active", scenario.id === draftId);
            choices.appendChild(button);
        });

        panel.appendChild(choices);

        specialWrap.hidden = draftId !== "matched_play";

        specialWrap.appendChild(
            makeElement("h3", "", "Matched Play – Sonderregel")
        );

        const specialSelect = document.createElement("select");
        specialSelect.className = "modal-name-input";
        specialSelect.setAttribute(
            "aria-label",
            "Matched-Play-Sonderregel auswählen"
        );

        specialSelect.appendChild(
            new Option("Sonderregel auswählen ...", "")
        );

        MATCHED_SPECIAL_RULES.forEach(rule => {
            specialSelect.appendChild(
                new Option(rule.name, rule.id)
            );
        });

        specialSelect.value = draftSpecial;

        specialSelect.addEventListener("change", () => {
            draftSpecial = specialSelect.value;
            scenarioDraftSpecial = draftSpecial;

            const scenario = SCENARIOS.find(item => item.id === draftId);

            if (scenario) {
                showScenarioDetails(details, scenario, draftSpecial);
            }
        });

        specialWrap.appendChild(specialSelect);
        panel.appendChild(specialWrap);

        const saveButton = makeButton(
            current ? "Szenarioauswahl aktualisieren" : "Szenario festlegen",
            "btn",
            async () => {
                if (!draftId) {
                    showMessage("Bitte wähle ein Szenario aus.");
                    return;
                }

                if (draftId === "matched_play" && !draftSpecial) {
                    showMessage(
                        "Bitte wähle auch eine Matched-Play-Sonderregel aus."
                    );
                    return;
                }

                saveButton.disabled = true;

                try {
                    await sendScenarioAction(activeGame, "scenario", {
                        scenarioId: draftId,
                        specialRuleId: draftId === "matched_play"
                            ? draftSpecial
                            : null
                    });

                    scenarioDraftId = null;
                    scenarioDraftSpecial = null;

                    showMessage(
                        "Szenario gespeichert. Spieler B muss die Auswahl bestätigen."
                    );

                    await refreshLobby(activeGame);

                } catch (error) {
                    showMessage(
                        `Szenario konnte nicht gespeichert werden: ${error.message}`
                    );
                } finally {
                    saveButton.disabled = false;
                }
            }
        );

        panel.appendChild(saveButton);

        if (draftId) {
            const draftScenario = SCENARIOS.find(item => item.id === draftId);

            if (draftScenario) {
                showScenarioDetails(details, draftScenario, draftSpecial);
            }
        } else {
            showScenarioDetails(details, SCENARIOS[0]);
        }

        panel.appendChild(details);

        if (current) {
            panel.appendChild(
                makeElement(
                    "p",
                    current.confirmedByB ? "lobby-ready" : "lobby-waiting",
                    current.confirmedByB
                        ? "Spieler B hat das Szenario bestätigt. Die Vorbereitung ist abgeschlossen."
                        : "Warte auf die Bestätigung von Spieler B."
                )
            );
        }

    } else {
        if (!selected) {
            panel.appendChild(
                makeElement(
                    "p",
                    "lobby-waiting",
                    "Spieler A hat noch kein Szenario ausgewählt."
                )
            );

            panel.appendChild(
                makeElement(
                    "p",
                    "",
                    "Du kannst die Regeln aller Szenarien bereits ansehen, während du auf die Auswahl wartest."
                )
            );

            const viewerChoices = makeElement("div", "scenario-choice-list");

            SCENARIOS.forEach(scenario => {
                const button = makeButton(
                    scenario.name,
                    "modal-close scenario-choice",
                    () => {
                        viewerChoices.querySelectorAll("button").forEach(item => {
                            item.classList.remove("active");
                        });

                        button.classList.add("active");

                        showScenarioDetails(details, scenario);
                    }
                );

                viewerChoices.appendChild(button);
            });

            panel.appendChild(viewerChoices);
            showScenarioDetails(details, SCENARIOS[0]);
            panel.appendChild(details);

        } else {
            panel.appendChild(
                makeElement("h3", "", "Szenarioregeln ansehen")
            );

            const viewerChoices = makeElement("div", "scenario-choice-list");

            let viewedScenario =
                SCENARIOS.find(item => item.id === scenarioViewedId) || selected;

            SCENARIOS.forEach(scenario => {
                const button = makeButton(
                    scenario.name,
                    "modal-close scenario-choice",
                    () => {
                        viewedScenario = scenario;
                        scenarioViewedId = scenario.id;

                        viewerChoices.querySelectorAll("button").forEach(item => {
                            item.classList.remove("active");
                        });

                        button.classList.add("active");

                        showScenarioDetails(
                            details,
                            scenario,
                            scenario.id === selected.id
                                ? current.specialRuleId
                                : null
                        );
                    }
                );

                button.classList.toggle(
                    "active",
                    scenario.id === viewedScenario.id
                );

                viewerChoices.appendChild(button);
            });

            panel.appendChild(viewerChoices);

            showScenarioDetails(
                details,
                viewedScenario,
                viewedScenario.id === selected.id
                    ? current.specialRuleId
                    : null
            );

            panel.appendChild(details);

            const selectedSpecial = MATCHED_SPECIAL_RULES.find(
                rule => rule.id === current.specialRuleId
            );

            panel.appendChild(
                makeElement(
                    "p",
                    "scenario-selected-label",
                    `Spieler A hat gewählt: ${selected.name}${
                        selected.id === "matched_play"
                            ? " – " + (selectedSpecial?.name || "Sonderregel")
                            : ""
                    }`
                )
            );

            panel.appendChild(
                makeElement(
                    "p",
                    current.confirmedByB ? "lobby-ready" : "lobby-waiting",
                    current.confirmedByB
                        ? "Du hast das Szenario bestätigt."
                        : "Bitte prüfe die Auswahl von Spieler A und bestätige sie."
                )
            );

            if (!current.confirmedByB) {
                const confirmButton = makeButton(
                    "Szenario bestätigen",
                    "btn",
                    async () => {
                        confirmButton.disabled = true;

                        try {
                            await sendScenarioAction(
                                activeGame,
                                "scenario/confirm"
                            );

                            showMessage(
                                "Szenario bestätigt. Die Vorbereitung ist abgeschlossen."
                            );

                            await refreshLobby(activeGame);

                        } catch (error) {
                            showMessage(
                                `Bestätigung fehlgeschlagen: ${error.message}`
                            );
                        } finally {
                            confirmButton.disabled = false;
                        }
                    }
                );

                panel.appendChild(confirmButton);
            }
        }
    }

    container.appendChild(panel);
}

// =========================================
// LOBBY AKTUALISIERUNG STOPPEN
// =========================================

function stopLobbyRefresh() {
    // Es gibt bewusst keine automatische Aktualisierung im Hintergrund.
    lobbyTimer = null;
}

// =========================================
// LOBBY ANZEIGEN
// =========================================

function showLobbyShell(activeGame) {
    stopLobbyRefresh();
    activeLobbyTab = "own";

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

    const tabBar = makeElement("nav", "lobby-tabs");
    tabBar.id = "lobbyTabs";

    const playersContainer = makeElement("div", "lobby-players");
    playersContainer.id = "lobbyPlayers";

    const gameplayContainer = makeElement("div", "lobby-gameplay");
    gameplayContainer.id = "lobbyGameplay";
    gameplayContainer.hidden = true;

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
        tabBar,
        playersContainer,
        gameplayContainer,
        refreshButton,
        leaveButton
    );

    lobby.hidden = false;

    refreshLobby(activeGame);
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
        const tabBar = document.getElementById("lobbyTabs");
        const gameplayContainer = document.getElementById("lobbyGameplay");

        if (!statusPanel || !playersContainer || !tabBar || !gameplayContainer) return;

        const playerA = game.players?.A || "Spieler A";
        const playerB = game.players?.B || null;
        const setupA = game.state?.players?.A || null;
        const setupB = game.state?.players?.B || null;
        const ownKey = game.yourPlayer || activeGame.player;
        const opponentKey = ownKey === "A" ? "B" : "A";
        const isStarted = game.status === "started";

        statusPanel.replaceChildren();

        if (isStarted) {
            statusPanel.appendChild(makeElement("h3", "lobby-ready", "Die Partie läuft!"));
            statusPanel.appendChild(makeElement("p", "", "Spielstand und Zugreihenfolge werden synchronisiert."));
            tabBar.hidden = true;
            playersContainer.hidden = true;
            gameplayContainer.hidden = false;
            renderGameplayPanel(gameplayContainer, game, activeGame);
            return;
        }

        gameplayContainer.hidden = true;
        tabBar.hidden = false;
        playersContainer.hidden = false;

        if (playerB) {
            statusPanel.append(
                makeElement("h3", "lobby-ready", "Beide Spieler sind beigetreten!"),
                makeElement("p", "", "Die Aufstellungen beider Spieler sind geladen.")
            );
        } else {
            statusPanel.append(
                makeElement("h3", "lobby-waiting", "Warte auf Spieler B ..."),
                makeElement("p", "", "Teile den Spielcode mit deinem Mitspieler.")
            );
        }

        const scenario = game.state?.scenario;
        if (scenario?.confirmedByB) {
            if (scenario.readyByB) {
                statusPanel.appendChild(
                    makeElement("p", "lobby-ready", "Spieler B ist bereit. Spieler A kann die Partie starten.")
                );

                if (ownKey === "A") {
                    const startButton = makeButton(
                        "Partie starten",
                        "btn lobby-start-button",
                        async () => {
                            startButton.disabled = true;
                            try {
                                await sendScenarioAction(activeGame, "start");
                                activeGameplayTab = "state";
                                showMessage("Die Partie wurde gestartet.");
                                await refreshLobby(activeGame);
                            } catch (error) {
                                showMessage(`Partie konnte nicht gestartet werden: ${error.message}`);
                                startButton.disabled = false;
                            }
                        }
                    );
                    statusPanel.appendChild(startButton);
                }
            } else if (ownKey === "B") {
                statusPanel.appendChild(
                    makeElement("p", "lobby-waiting", "Szenario bestätigt. Gib jetzt dein Okay, dass du spielbereit bist.")
                );
                const readyButton = makeButton(
                    "Ich bin bereit",
                    "btn lobby-start-button",
                    async () => {
                        readyButton.disabled = true;
                        try {
                            await sendScenarioAction(activeGame, "scenario/ready");
                            showMessage("Du hast deine Bereitschaft bestätigt.");
                            await refreshLobby(activeGame);
                        } catch (error) {
                            showMessage(`Bereitschaft konnte nicht bestätigt werden: ${error.message}`);
                            readyButton.disabled = false;
                        }
                    }
                );
                statusPanel.appendChild(readyButton);
            } else {
                statusPanel.appendChild(
                    makeElement("p", "lobby-waiting", "Szenario bestätigt. Warte auf die Bereitschaftsbestätigung von Spieler B.")
                );
            }
        }

        const tabs = [
            { id: "own", label: "Eigene Force" },
            { id: "opponent", label: "Gegner" },
            { id: "scenario", label: "Szenario" }
        ];

        tabBar.replaceChildren();
        tabs.forEach(tab => {
            const button = makeButton(
                tab.label,
                `lobby-tab${activeLobbyTab === tab.id ? " active" : ""}`,
                () => {
                    activeLobbyTab = tab.id;
                    refreshLobby(activeGame);
                }
            );
            button.setAttribute("aria-pressed", String(activeLobbyTab === tab.id));
            tabBar.appendChild(button);
        });

        playersContainer.replaceChildren();

        if (activeLobbyTab === "own") {
            const ownSetup = ownKey === "A" ? setupA : setupB;
            const ownName = ownKey === "A" ? playerA : (playerB || "Spieler B – wartet noch");
            renderPlayerSetup(playersContainer, ownKey, ownName, ownSetup);
        } else if (activeLobbyTab === "opponent") {
            const opponentSetup = opponentKey === "A" ? setupA : setupB;
            const opponentName = opponentKey === "A" ? playerA : (playerB || "Spieler B – wartet noch");
            renderPlayerSetup(playersContainer, opponentKey, opponentName, opponentSetup);
        } else {
            renderScenarioPanel(playersContainer, game, activeGame);
        }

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
