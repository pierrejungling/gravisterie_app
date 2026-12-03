import {
    getFrenchWordVariants,
    levenshteinDistance,
    matchesFlexibleSearch,
    normalizeSearchText,
    scoreFlexibleSearch,
} from './search.util';

describe('search.util', () => {
    describe('normalizeSearchText', () => {
        it('ignore la casse et les accents', () => {
            expect(normalizeSearchText('Éléonore Müller')).toBe('eleonore muller');
        });
    });

    describe('getFrenchWordVariants', () => {
        it('produit des variantes singulier/pluriel', () => {
            expect(getFrenchWordVariants('gravures')).toContain('gravure');
            expect(getFrenchWordVariants('trophees')).toContain('trophee');
        });
    });

    describe('matchesFlexibleSearch', () => {
        it('trouve malgré accents et majuscules', () => {
            expect(matchesFlexibleSearch('Trophée gravé pour Dupont', 'trophee')).toBe(true);
        });

        it('trouve malgré un pluriel', () => {
            expect(matchesFlexibleSearch('Commande de gravures sur bois', 'gravure')).toBe(true);
        });

        it('trouve malgré une petite faute', () => {
            expect(matchesFlexibleSearch('Plaque personnalisée Martin', 'personnalise')).toBe(true);
        });

        it('trouve serre-livre écrit de plusieurs façons', () => {
            for (const q of ['serres livre', 'serre livre', 'serrelivre', 'serres-livres', 'Serre-Livres', 'sere livre']) {
                expect(matchesFlexibleSearch('Serre-livre chat en bois', q)).toBe(true);
            }
        });

        it('trouve un mot séparé tapé collé et inversement', () => {
            expect(matchesFlexibleSearch('Porte clés gravé', 'porteclé')).toBe(true);
            expect(matchesFlexibleSearch('Porteclé gravé', 'porte cle')).toBe(true);
        });

        it('ne confond pas deux mots qui ne diffèrent que par la première lettre', () => {
            expect(matchesFlexibleSearch('Verres gravés', 'serres')).toBe(false);
        });

        it('ne prend pas un mot plus court du texte pour la recherche entière', () => {
            expect(matchesFlexibleSearch('Gravure test laser', 'testevent')).toBe(false);
        });

        it('ne confond pas un mot court avec tout', () => {
            expect(matchesFlexibleSearch('Lampe en bois', 'chat')).toBe(false);
        });

        it('rejette une requête sans correspondance', () => {
            expect(matchesFlexibleSearch('Plaque personnalisée Martin', 'zucchini')).toBe(false);
        });
    });

    describe('scoreFlexibleSearch', () => {
        it('classe une correspondance exacte plus haut', () => {
            const exact = scoreFlexibleSearch('Gravure Dupont', 'gravure dupont');
            const partial = scoreFlexibleSearch('Gravure Dupont', 'dup');
            expect(exact).toBeGreaterThan(partial);
        });
    });

    describe('levenshteinDistance', () => {
        it('calcule la distance entre deux mots', () => {
            expect(levenshteinDistance('kitten', 'sitting')).toBe(3);
        });
    });
});
