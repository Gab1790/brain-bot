const WIKI_API_URL = 'https://stealabrainrot.fandom.com/api.php';
const CACHE_TTL_MS = 60 * 60 * 1000; // 1h

// Cache mémoire simple : nom (lowercase) -> { url, at }
const cache = new Map();

function cleanItemName(itemName) {
    return String(itemName || '')
        .replace(/\([^)]*\)/g, ' ')
        .replace(/\bx\s*\d+\b/gi, ' ')
        .replace(/\b(Rainbow|Gold|Diamond|Bloodrot|Candy|Lava|Galaxy|Normal)\b/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

async function getBrainrotImageUrl(itemName, fallbackUrl = null) {
    const searchTerm = cleanItemName(itemName);
    if (!searchTerm) return fallbackUrl;
    const key = searchTerm.toLowerCase();

    const cached = cache.get(key);
    if (cached && (Date.now() - cached.at) < CACHE_TTL_MS) {
        return cached.url || fallbackUrl;
    }

    try {
        const params = new URLSearchParams({
            action: 'query',
            generator: 'search',
            gsrsearch: searchTerm,
            gsrlimit: '1',
            prop: 'pageimages',
            piprop: 'thumbnail',
            pithumbsize: '400',
            format: 'json'
        });

        const res = await fetch(`${WIKI_API_URL}?${params.toString()}`, {
            signal: AbortSignal.timeout(2500)
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        const pages = data?.query?.pages;
        const firstPage = pages ? Object.values(pages)[0] : null;
        const url = firstPage?.thumbnail?.source || null;

        cache.set(key, { url, at: Date.now() });
        return url || fallbackUrl;
    } catch (err) {
        console.error(`Erreur récupération image Fandom pour "${itemName}":`, err.message);
        cache.set(key, { url: null, at: Date.now() });
        return fallbackUrl;
    }
}

module.exports = { getBrainrotImageUrl, cleanItemName };