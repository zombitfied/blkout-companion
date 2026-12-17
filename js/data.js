
const DATA_BASE = "./";

// =========================================
// JSON-DATEIEN LADEN
// =========================================

async function loadJSON(path) {
    const response = await fetch(`${DATA_BASE}${path}`);

    if (!response.ok) {
        throw new Error(
            `Datei konnte nicht geladen werden: ${path} (HTTP ${response.status})`
        );
    }

    return response.json();
}

// =========================================
// GESAMTEN SPIELDATEN-KATALOG LADEN
// =========================================

export async function loadGameData() {
    // Zentralen Katalog laden
    const catalog = await loadJSON("catalog/catalog.json");

    if (!Array.isArray(catalog.forces)) {
        throw new Error("Der Datenkatalog enthält keine gültige Force-Liste.");
    }

    const forces = [];

    // Jede Force und ihre Unit Cards laden
    for (const forceEntry of catalog.forces) {
        const force = await loadJSON(forceEntry.forceFile);

        const units = [];

        for (const unitPath of forceEntry.units) {
            const unit = await loadJSON(unitPath);
            units.push(unit);
        }

        forces.push({
            ...force,
            units
        });
    }

    return {
        catalog,
        forces
    };
}

// =========================================
// FORCE NACH ID FINDEN
// =========================================

export function getForceById(gameData, forceId) {
    return gameData.forces.find(
        force => force.id === forceId
    ) || null;
}

// =========================================
// UNIT CARD NACH ID FINDEN
// =========================================

export function getUnitById(gameData, unitId) {
    for (const force of gameData.forces) {
        const unit = force.units.find(
            entry => entry.id === unitId
        );

        if (unit) {
            return unit;
        }
    }

    return null;
}
 
