
const API_URL = "https://blkout-api.zombierfied.workers.dev";

// Zentrale Funktion für alle API-Anfragen
async function request(path, options = {}) {
    const headers = {
        "Content-Type": "application/json",
        ...options.headers
    };

    const response = await fetch(`${API_URL}${path}`, {
        ...options,
        headers
    });

    const data = await response.json();

    if (!response.ok) {
        throw new Error(
            data.error || data.message || `HTTP ${response.status}`
        );
    }

    return data;
}

// Worker-Verbindung prüfen
export async function checkAPI() {
    return request("/");
}

// Neue Partie erstellen
export async function createGame(playerName) {
    return request("/api/games", {
        method: "POST",
        body: JSON.stringify({ playerName })
    });
}

// Einer Partie beitreten
export async function joinGame(code, playerName) {
    return request(`/api/games/${encodeURIComponent(code)}/join`, {
        method: "POST",
        body: JSON.stringify({ playerName })
    });
}

// Partie laden
export async function getGame(code, token) {
    return request(`/api/games/${encodeURIComponent(code)}`, {
        method: "GET",
        headers: {
            Authorization: `Bearer ${token}`
        }
    });
}

// Spielstand speichern
export async function saveGameState(code, token, state) {
    return request(`/api/games/${encodeURIComponent(code)}/state`, {
        method: "PUT",
        headers: {
            Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ state })
    });
}

// Zug beenden
export async function endTurn(code, token) {
    return request(`/api/games/${encodeURIComponent(code)}/end-turn`, {
        method: "POST",
        headers: {
            Authorization: `Bearer ${token}`
        }
    });
}

