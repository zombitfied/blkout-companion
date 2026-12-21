const API_URL = "https://blkout-api.zombierfied.workers.dev";

// =========================================
// ZENTRALE API-ANFRAGE
// =========================================

async function request(path, options = {}) {
    const headers = {
        "Content-Type": "application/json",
        ...options.headers
    };

    const response = await fetch(`${API_URL}${path}`, {
        ...options,
        headers
    });

    let data;

    try {
        data = await response.json();
    } catch {
        throw new Error(
            `Ungültige Serverantwort (HTTP ${response.status})`
        );
    }

    if (!response.ok) {
        throw new Error(
            data.error ||
            data.message ||
            `HTTP ${response.status}`
        );
    }

    return data;
}

// =========================================
// API-VERBINDUNG PRÜFEN
// =========================================

export async function checkAPI() {
    return request("/");
}

// =========================================
// NEUE PARTIE ERSTELLEN
// =========================================

export async function createGame(playerName, setup) {
    return request("/api/games", {
        method: "POST",
        body: JSON.stringify({
            playerName,
            setup
        })
    });
}

// =========================================
// PARTIE BEITRETEN
// =========================================

export async function joinGame(code, playerName, setup) {
    return request(
        `/api/games/${encodeURIComponent(code)}/join`,
        {
            method: "POST",
            body: JSON.stringify({
                playerName,
                setup
            })
        }
    );
}

// =========================================
// PARTIE LADEN
// =========================================

export async function getGame(code, token) {
    return request(
        `/api/games/${encodeURIComponent(code)}`,
        {
            method: "GET",
            headers: {
                Authorization: `Bearer ${token}`
            }
        }
    );
}

// =========================================
// SZENARIO DURCH SPIELER A FESTLEGEN
// =========================================

export async function selectScenario(
    code,
    token,
    scenarioId,
    specialRuleId = null
) {
    return request(
        `/api/games/${encodeURIComponent(code)}/scenario`,
        {
            method: "POST",
            headers: {
                Authorization: `Bearer ${token}`
            },
            body: JSON.stringify({
                scenarioId,
                specialRuleId
            })
        }
    );
}

// =========================================
// SZENARIO DURCH SPIELER B BESTÄTIGEN
// =========================================

export async function confirmScenario(code, token) {
    return request(
        `/api/games/${encodeURIComponent(code)}/scenario/confirm`,
        {
            method: "POST",
            headers: {
                Authorization: `Bearer ${token}`
            },
            body: JSON.stringify({})
        }
    );
}

// =========================================
// SPIELSTAND SPEICHERN
// =========================================

export async function saveGameState(code, token, state) {
    return request(
        `/api/games/${encodeURIComponent(code)}/state`,
        {
            method: "PUT",
            headers: {
                Authorization: `Bearer ${token}`
            },
            body: JSON.stringify({
                state
            })
        }
    );
}

// =========================================
// ZUG BEENDEN
// =========================================

export async function endTurn(code, token) {
    return request(
        `/api/games/${encodeURIComponent(code)}/end-turn`,
        {
            method: "POST",
            headers: {
                Authorization: `Bearer ${token}`
            },
            body: JSON.stringify({})
        }
    );
}
