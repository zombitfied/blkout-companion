const API_URL = "https://blkout-api.zombierfied.workers.dev";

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
        throw new Error(`Ungültige Serverantwort (HTTP ${response.status})`);
    }

    if (!response.ok) {
        throw new Error(
            data.error || data.message || `HTTP ${response.status}`
        );
    }

    return data;
}

export async function checkAPI() {
    return request("/");
}

export async function createGame(playerName, setup) {
    return request("/api/games", {
        method: "POST",
        body: JSON.stringify({
            playerName,
            setup
        })
    });
}

export async function joinGame(code, playerName, setup) {
    return request(`/api/games/${encodeURIComponent(code)}/join`, {
        method: "POST",
        body: JSON.stringify({
            playerName,
            setup
        })
    });
}

export async function getGame(code, token) {
    return request(`/api/games/${encodeURIComponent(code)}`, {
        method: "GET",
        headers: {
            Authorization: `Bearer ${token}`
        }
    });
}

export async function saveGameState(code, token, state) {
    return request(`/api/games/${encodeURIComponent(code)}/state`, {
        method: "PUT",
        headers: {
            Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ state })
    });
}

export async function endTurn(code, token) {
    return request(`/api/games/${encodeURIComponent(code)}/end-turn`, {
        method: "POST",
        headers: {
            Authorization: `Bearer ${token}`
        }
    });
}
