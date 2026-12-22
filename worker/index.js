const corsHeaders = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization"
};

function response(data, status = 200) {
    return new Response(JSON.stringify(data), {
        status,
        headers: {
            ...corsHeaders,
            "Content-Type": "application/json"
        }
    });
}

function randomString(length = 8) {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const bytes = crypto.getRandomValues(new Uint8Array(length));

    return Array.from(
        bytes,
        byte => chars[byte % chars.length]
    ).join("");
}

function randomToken() {
    const bytes = crypto.getRandomValues(new Uint8Array(32));

    return Array.from(
        bytes,
        byte => byte.toString(16).padStart(2, "0")
    ).join("");
}

async function hashToken(token) {
    const data = new TextEncoder().encode(token);
    const hash = await crypto.subtle.digest("SHA-256", data);

    return Array.from(
        new Uint8Array(hash),
        byte => byte.toString(16).padStart(2, "0")
    ).join("");
}

async function readGame(env, code) {
    const data = await env.GAMES.get("game:" + code);
    return data ? JSON.parse(data) : null;
}

async function saveGame(env, code, game) {
    await env.GAMES.put("game:" + code, JSON.stringify(game));
}

async function getPlayer(request, game) {
    const header = request.headers.get("Authorization") || "";

    const token = header.startsWith("Bearer ")
        ? header.slice(7)
        : "";

    if (!token) return null;

    const hash = await hashToken(token);

    for (const player of ["A", "B"]) {
        if (game.players[player]?.tokenHash === hash) {
            return player;
        }
    }

    return null;
}

async function readBody(request) {
    const text = await request.text();

    if (text.length > 1000000) {
        throw new Error("Request body too large");
    }

    return JSON.parse(text);
}

// =========================================
// SPIELVORBEREITUNG PRÜFEN
// =========================================

function validateSetup(setup) {
    if (!setup || typeof setup !== "object" || Array.isArray(setup)) {
        return { error: "Missing player setup" };
    }

    if (setup.gameMode !== "multiplayer") {
        return { error: "Only multiplayer setup is supported" };
    }

    const validSizes = [
        "small",
        "medium",
        "large",
        "custom"
    ];

    if (!validSizes.includes(setup.gameSize)) {
        return { error: "Invalid game size" };
    }

    const groupCount = Number(setup.groupCount);

    if (
        !Number.isInteger(groupCount) ||
        groupCount < 1 ||
        groupCount > 20
    ) {
        return { error: "Invalid Unit Card count" };
    }

    const expectedCounts = {
        small: 1,
        medium: 2,
        large: 3
    };

    if (
        expectedCounts[setup.gameSize] &&
        expectedCounts[setup.gameSize] !== groupCount
    ) {
        return { error: "Game size does not match Unit Card count" };
    }

    if (
        typeof setup.forceId !== "string" ||
        !setup.forceId.trim()
    ) {
        return { error: "Invalid Force selection" };
    }

    if (
        !Array.isArray(setup.unitIds) ||
        setup.unitIds.length !== groupCount
    ) {
        return {
            error: `Exactly ${groupCount} Unit Cards must be selected`
        };
    }

    if (
        setup.unitIds.some(
            id => typeof id !== "string" || !id.trim()
        )
    ) {
        return { error: "Invalid Unit Card selection" };
    }

    if (new Set(setup.unitIds).size !== setup.unitIds.length) {
        return { error: "Duplicate Unit Cards are not allowed" };
    }

    return {
        setup: {
            gameMode: "multiplayer",
            gameSize: setup.gameSize,
            groupCount,
            forceId: setup.forceId.trim(),
            unitIds: setup.unitIds.map(id => id.trim())
        }
    };
}

// =========================================
// WORKER
// =========================================

export default {
    async fetch(request, env) {
        if (request.method === "OPTIONS") {
            return new Response(null, {
                status: 204,
                headers: corsHeaders
            });
        }

        try {
            const url = new URL(request.url);
            const path = url.pathname.replace(/\/+$/, "") || "/";

            // API-Status
            if (path === "/" && request.method === "GET") {
                return response({
                    message: "BLKOUT Companion API is running",
                    version: "1.2"
                });
            }

            // =====================================
            // NEUE PARTIE ERSTELLEN
            // =====================================

            if (path === "/api/games" && request.method === "POST") {
                const body = await readBody(request);

                const playerName =
                    String(body.playerName || "Player A")
                        .trim()
                        .slice(0, 40) || "Player A";

                const validation = validateSetup(body.setup);

                if (validation.error) {
                    return response({
                        error: validation.error
                    }, 400);
                }

                const setup = validation.setup;

                let code;
                let existing;

                do {
                    code = randomString(8);
                    existing = await readGame(env, code);
                } while (existing);

                const token = randomToken();
                const now = new Date().toISOString();

                const game = {
                    code,
                    status: "waiting",
                    round: 1,
                    activePlayer: "A",

                    players: {
                        A: {
                            name: playerName,
                            tokenHash: await hashToken(token)
                        },
                        B: null
                    },

                    state: {
                        preparation: {
                            gameMode: setup.gameMode,
                            gameSize: setup.gameSize,
                            groupCount: setup.groupCount
                        },

                        players: {
                            A: setup,
                            B: null
                        },

                        gameplay: {}
                    },

                    createdAt: now,
                    updatedAt: now
                };

                await saveGame(env, code, game);

                return response({
                    success: true,
                    code,
                    player: "A",
                    token
                }, 201);
            }

            // =====================================
            // PARTIE BEITRETEN
            // =====================================

            const joinMatch = path.match(
                /^\/api\/games\/([A-Z0-9]+)\/join$/
            );

            if (joinMatch && request.method === "POST") {
                const code = joinMatch[1];
                const game = await readGame(env, code);

                if (!game) {
                    return response({
                        error: "Game not found"
                    }, 404);
                }

                if (game.players.B) {
                    return response({
                        error: "Game is already full"
                    }, 409);
                }

                const body = await readBody(request);

                const playerName =
                    String(body.playerName || "Player B")
                        .trim()
                        .slice(0, 40) || "Player B";

                const validation = validateSetup(body.setup);

                if (validation.error) {
                    return response({
                        error: validation.error
                    }, 400);
                }

                const setup = validation.setup;
                const creatorSetup = game.state?.players?.A;

                if (!creatorSetup) {
                    return response({
                        error: "The creator has not submitted a player setup"
                    }, 400);
                }

                if (creatorSetup.groupCount !== setup.groupCount) {
                    return response({
                        error:
                            `This game requires ${creatorSetup.groupCount} Unit Cards per player`
                    }, 400);
                }

                const token = randomToken();

                game.players.B = {
                    name: playerName,
                    tokenHash: await hashToken(token)
                };

                game.state.players.B = setup;

                game.status = "active";
                game.updatedAt = new Date().toISOString();

                await saveGame(env, code, game);

                return response({
                    success: true,
                    code,
                    player: "B",
                    token
                });
            }

            // =====================================
            // PARTIE LADEN / SPIELSTAND
            // =====================================

            const gameMatch = path.match(
                /^\/api\/games\/([A-Z0-9]+)(?:\/(state|end-turn|scenario|scenario\/confirm|scenario\/ready|start))?$/
            );

            if (!gameMatch) {
                return response({
                    error: "Unknown API route"
                }, 404);
            }

            const code = gameMatch[1];
            const action = gameMatch[2] || "";

            const game = await readGame(env, code);

            if (!game) {
                return response({
                    error: "Game not found"
                }, 404);
            }

            const player = await getPlayer(request, game);

            if (!player) {
                return response({
                    error: "Invalid access token"
                }, 401);
            }

            // =====================================
            // SZENARIO DURCH SPIELER A FESTLEGEN
            // =====================================

            if (request.method === "POST" && action === "scenario") {
                if (player !== "A") {
                    return response({
                        error: "Only Player A may choose the scenario"
                    }, 403);
                }

                if (!game.players.B) {
                    return response({
                        error: "Player B must join before choosing a scenario"
                    }, 409);
                }

                const body = await readBody(request);

                const validScenarios = [
                    "dockyard_assault",
                    "server_defense",
                    "hvt_evac",
                    "zero_day",
                    "matched_play"
                ];

                const validSpecialRules = [
                    "dome_shields",
                    "scrambling",
                    "drone_swarms"
                ];

                if (!validScenarios.includes(body.scenarioId)) {
                    return response({
                        error: "Invalid scenario selection"
                    }, 400);
                }

                if (
                    body.scenarioId === "matched_play" &&
                    !validSpecialRules.includes(body.specialRuleId)
                ) {
                    return response({
                        error: "A Matched Play special rule must be selected"
                    }, 400);
                }

                if (
                    body.scenarioId !== "matched_play" &&
                    body.specialRuleId != null
                ) {
                    return response({
                        error: "This scenario does not use a Matched Play special rule"
                    }, 400);
                }

                game.state = game.state || {};

                game.state.scenario = {
                    id: body.scenarioId,
                    specialRuleId: body.scenarioId === "matched_play"
                        ? body.specialRuleId
                        : null,
                    selectedBy: "A",
                    confirmedByB: false,
                    confirmedAt: null,
                    readyByB: false,
                    readyAt: null,
                    selectedAt: new Date().toISOString()
                };

                game.updatedAt = new Date().toISOString();
                await saveGame(env, code, game);

                return response({
                    success: true,
                    message: "Scenario saved. Waiting for Player B confirmation.",
                    scenario: game.state.scenario
                });
            }

            // =====================================
            // SZENARIO DURCH SPIELER B BESTÄTIGEN
            // =====================================

            if (request.method === "POST" && action === "scenario/confirm") {
                if (player !== "B") {
                    return response({
                        error: "Only Player B may confirm the scenario"
                    }, 403);
                }

                const scenario = game.state?.scenario;

                if (!scenario?.id) {
                    return response({
                        error: "Player A has not selected a scenario yet"
                    }, 409);
                }

                scenario.confirmedByB = true;
                scenario.confirmedAt = new Date().toISOString();

                game.updatedAt = new Date().toISOString();
                await saveGame(env, code, game);

                return response({
                    success: true,
                    message: "Scenario confirmed",
                    scenario
                });
            }

            // =====================================
            // SPIELER B BESTÄTIGT SPIELBEREITSCHAFT
            // =====================================

            if (request.method === "POST" && action === "scenario/ready") {
                if (player !== "B") {
                    return response({
                        error: "Only Player B may confirm readiness"
                    }, 403);
                }

                const scenario = game.state?.scenario;

                if (!scenario?.id || !scenario.confirmedByB) {
                    return response({
                        error: "The scenario must be confirmed before readiness"
                    }, 409);
                }

                scenario.readyByB = true;
                scenario.readyAt = new Date().toISOString();
                game.updatedAt = new Date().toISOString();
                await saveGame(env, code, game);

                return response({
                    success: true,
                    message: "Player B is ready",
                    scenario
                });
            }

            // =====================================
            // PARTIE STARTEN
            // =====================================

            if (request.method === "POST" && action === "start") {
                if (player !== "A") {
                    return response({
                        error: "Only Player A may start the game"
                    }, 403);
                }

                if (!game.players.B) {
                    return response({
                        error: "Player B must join before the game can start"
                    }, 409);
                }

                if (!game.state?.scenario?.confirmedByB) {
                    return response({
                        error: "The scenario must be confirmed before the game can start"
                    }, 409);
                }

                if (!game.state?.scenario?.readyByB) {
                    return response({
                        error: "Player B must confirm readiness before the game can start"
                    }, 409);
                }

                if (game.status !== "started") {
                    game.status = "started";
                    game.round = 1;
                    game.activePlayer = "A";
                    game.state.gameplay = {
                        victoryPoints: { A: 0, B: 0 },
                        startedAt: new Date().toISOString()
                    };
                    game.startedAt = new Date().toISOString();
                    game.updatedAt = new Date().toISOString();
                    await saveGame(env, code, game);
                }

                return response({
                    success: true,
                    message: "Game started",
                    status: game.status,
                    round: game.round,
                    activePlayer: game.activePlayer,
                    gameplay: game.state.gameplay
                });
            }

            // =====================================
            // PARTIE ABRUFEN
            // =====================================

            if (request.method === "GET" && !action) {
                return response({
                    success: true,
                    code: game.code,
                    status: game.status,
                    round: game.round,
                    activePlayer: game.activePlayer,
                    yourPlayer: player,

                    players: {
                        A: game.players.A?.name || null,
                        B: game.players.B?.name || null
                    },

                    state: game.state,
                    updatedAt: game.updatedAt
                });
            }

            // =====================================
            // SPIELSTAND SPEICHERN
            // =====================================

            if (request.method === "PUT" && action === "state") {
                if (game.status !== "started") {
                    return response({
                        error: "The game has not started yet"
                    }, 409);
                }

                if (game.activePlayer !== player) {
                    return response({
                        error: "It is not your turn",
                        activePlayer: game.activePlayer
                    }, 403);
                }

                const body = await readBody(request);

                if (
                    !body.state ||
                    typeof body.state !== "object" ||
                    Array.isArray(body.state)
                ) {
                    return response({
                        error: "Invalid game state"
                    }, 400);
                }

                const currentState =
                    game.state && typeof game.state === "object"
                        ? game.state
                        : {};

                game.state = {
                    ...currentState,
                    ...body.state
                };

                // Die Aufstellungen und Szenarioauswahl dürfen
                // nicht durch einen späteren Spielstand überschrieben werden.
                if (currentState.preparation !== undefined) {
                    game.state.preparation = currentState.preparation;
                }

                if (currentState.players !== undefined) {
                    game.state.players = currentState.players;
                }

                if (currentState.scenario !== undefined) {
                    game.state.scenario = currentState.scenario;
                }

                game.updatedAt = new Date().toISOString();

                await saveGame(env, code, game);

                return response({
                    success: true,
                    message: "Game state saved",
                    updatedAt: game.updatedAt
                });
            }

            // =====================================
            // ZUG BEENDEN
            // =====================================

            if (request.method === "POST" && action === "end-turn") {
                if (game.status !== "started") {
                    return response({
                        error: "The game has not started yet"
                    }, 409);
                }

                if (game.activePlayer !== player) {
                    return response({
                        error: "It is not your turn"
                    }, 403);
                }

                game.activePlayer =
                    player === "A" ? "B" : "A";

                if (player === "B") {
                    game.round += 1;
                }

                game.updatedAt = new Date().toISOString();

                await saveGame(env, code, game);

                return response({
                    success: true,
                    message: "Turn ended",
                    activePlayer: game.activePlayer,
                    round: game.round
                });
            }

            return response({
                error: "Method not allowed"
            }, 405);

        } catch (error) {
            return response({
                error: "Server error",
                message: error.message
            }, 500);
        }
    }
};
