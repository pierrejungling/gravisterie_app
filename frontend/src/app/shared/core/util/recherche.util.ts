/**
 * Recherche tolérante, partagée par toute l'app (copie identique côté back :
 * backend/src/module/lag/util/search.util.ts).
 * Ignore la casse, les accents, la ponctuation et les tirets ; accepte les pluriels,
 * les mots collés ou séparés (« serre-livre », « serre livre », « serrelivre », « serres livres »)
 * et les petites fautes de frappe.
 */
export function normalizeSearchText(value: string): string {
    return (value || '')
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .toLowerCase()
        .replace(/œ/g, 'oe')
        .replace(/æ/g, 'ae')
        .replace(/[^a-z0-9@.+]+/g, ' ')
        .replace(/(^|\s)[.+]+|[.+]+(?=\s|$)/g, ' ')
        .trim()
        .replace(/\s+/g, ' ');
}

export function getFrenchWordVariants(word: string): string[] {
    const variants = new Set<string>([word]);
    if (word.length <= 2) {
        return [...variants];
    }

    if (word.endsWith('eaux') && word.length > 5) {
        variants.add(word.slice(0, -4) + 'eau');
    }
    if (word.endsWith('aux') && word.length > 4) {
        variants.add(word.slice(0, -3) + 'al');
    }
    if (word.endsWith('eux') && word.length > 4) {
        variants.add(word.slice(0, -3) + 'eu');
    }
    if (word.endsWith('es') && word.length > 3) {
        variants.add(word.slice(0, -2));
    }
    if (word.endsWith('s') && word.length > 2) {
        variants.add(word.slice(0, -1));
    }
    if (word.endsWith('x') && word.length > 2) {
        variants.add(word.slice(0, -1));
    }

    return [...variants];
}

/** Forme courte d'un mot (sans marque du pluriel), pour comparer « serres » et « serre ». */
function stem(word: string): string {
    if (word.length <= 3) return word;
    if (word.endsWith('eaux') && word.length > 5) return word.slice(0, -1);
    if (word.endsWith('aux') && word.length > 4) return word.slice(0, -3) + 'al';
    if ((word.endsWith('s') || word.endsWith('x')) && !word.endsWith('ss')) return word.slice(0, -1);
    return word;
}

/** Texte sans espaces, chaque mot ramené au singulier : « Serres-livres » → « serrelivre ». */
function compactStem(normalized: string): string {
    return normalized.split(' ').filter(Boolean).map(stem).join('');
}

export function levenshteinDistance(a: string, b: string): number {
    if (a === b) {
        return 0;
    }
    if (!a.length) {
        return b.length;
    }
    if (!b.length) {
        return a.length;
    }

    let previous = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
        const current = [i];
        for (let j = 1; j <= b.length; j++) {
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;
            current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost);
        }
        previous = current;
    }

    return previous[b.length];
}

function maxAllowedDistance(wordLength: number): number {
    if (wordLength <= 3) {
        return 0;
    }
    if (wordLength <= 5) {
        return 1;
    }
    if (wordLength <= 8) {
        return 2;
    }
    return 3;
}

function tokenMatchesHaystack(
    queryToken: string,
    haystackTokens: string[],
    fullHaystack: string,
    compactHaystack: string,
): { match: boolean; score: number } {
    const queryVariants = getFrenchWordVariants(queryToken);

    for (const variant of queryVariants) {
        if (fullHaystack.includes(variant)) {
            return { match: true, score: variant === queryToken ? 40 : 30 };
        }
    }

    // Mot tapé collé alors qu'il est en deux morceaux (« serrelivre » pour « serre-livre »).
    if (queryToken.length >= 4) {
        const stemmed = stem(queryToken);
        if (compactHaystack.includes(stemmed)) {
            return { match: true, score: 30 };
        }
    }

    let bestScore = 0;

    for (const hayToken of haystackTokens) {
        for (const variant of queryVariants) {
            if (hayToken === variant) {
                return { match: true, score: 50 };
            }

            const hayVariants = getFrenchWordVariants(hayToken);
            for (const hayVariant of hayVariants) {
                if (hayVariant === variant) {
                    bestScore = Math.max(bestScore, 35);
                }
            }

            // Petite faute de frappe : la première lettre est presque toujours juste (évite « serres » → « verres »).
            const maxDistance = maxAllowedDistance(Math.min(variant.length, hayToken.length));
            if (maxDistance > 0 && variant[0] === hayToken[0] && Math.abs(variant.length - hayToken.length) <= maxDistance
                && levenshteinDistance(variant, hayToken) <= maxDistance) {
                bestScore = Math.max(bestScore, 20);
            }

            // Début de mot (frappe en cours) : « grav » trouve « gravure ».
            if (variant.length >= 3 && hayToken.startsWith(variant)) {
                bestScore = Math.max(bestScore, 25);
            }
        }
    }

    return { match: bestScore > 0, score: bestScore };
}

export function scoreFlexibleSearch(haystack: string, query: string): number {
    const normalizedHaystack = normalizeSearchText(haystack);
    const normalizedQuery = normalizeSearchText(query);

    if (!normalizedQuery || normalizedQuery.length < 2) {
        return 0;
    }

    if (normalizedHaystack.includes(normalizedQuery)) {
        // Bonus quand la recherche correspond au début du texte (souvent le nom).
        return 100 + normalizedQuery.length + (normalizedHaystack.startsWith(normalizedQuery) ? 20 : 0);
    }

    const compactHaystack = compactStem(normalizedHaystack);
    const compactQuery = compactStem(normalizedQuery);
    if (compactQuery.length >= 4 && compactHaystack.includes(compactQuery)) {
        return 90 + compactQuery.length;
    }

    const queryTokens = normalizedQuery.split(' ').filter((token) => token.length > 0);
    const haystackTokens = normalizedHaystack.split(' ').filter((token) => token.length > 0);

    let totalScore = 0;
    for (const token of queryTokens) {
        const result = tokenMatchesHaystack(token, haystackTokens, normalizedHaystack, compactHaystack);
        if (!result.match) {
            return 0;
        }
        totalScore += result.score;
    }

    return totalScore;
}

export function matchesFlexibleSearch(haystack: string, query: string): boolean {
    return scoreFlexibleSearch(haystack, query) > 0;
}

/**
 * Filtre côté écran : vide = tout passe ; un seul caractère = simple « contient » ;
 * sinon recherche tolérante. Les résultats gardent l'ordre d'origine sauf si `trierParScore`.
 */
export function filtrerRecherche<T>(liste: T[], query: string, texte: (item: T) => string, trierParScore = false): T[] {
    const q = normalizeSearchText(query);
    if (!q) return liste;
    if (q.length < 2) return liste.filter((item) => normalizeSearchText(texte(item)).includes(q));
    const notes = liste
        .map((item, rang) => ({ item, rang, score: scoreFlexibleSearch(texte(item), q) }))
        .filter((e) => e.score > 0);
    if (trierParScore) notes.sort((a, b) => b.score - a.score || a.rang - b.rang);
    return notes.map((e) => e.item);
}

/** Vrai si `texte` correspond à la recherche (vide = toujours vrai, 1 caractère = « contient »). */
export function correspondRecherche(texte: string, query: string): boolean {
    const q = normalizeSearchText(query);
    if (!q) return true;
    if (q.length < 2) return normalizeSearchText(texte).includes(q);
    return scoreFlexibleSearch(texte, q) > 0;
}
