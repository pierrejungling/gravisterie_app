import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Bon, Commande, Evenement, SiteItem } from '../model/entity';
import { StatutCommande } from '../model/entity/enum';
import { scoreFlexibleSearch } from '../util/search.util';
import { CommandeService } from './commande.service';
import { ClientService } from './client.service';
import { SiteR2Service } from './site_r2.service';

export type TypeResultat = 'commande' | 'client' | 'produit' | 'projet' | 'evenement' | 'bon';

/** Une ligne de la recherche globale (barre du haut), quel que soit le module. */
export interface ResultatRecherche {
    type: TypeResultat;
    id: string;
    titre: string;
    /** Ligne secondaire : client, catégorie, lieu… */
    detail: string;
    /** État court affiché en pastille (En cours, Masqué, Confirmé…). */
    etat: string | null;
    /** Teinte de la pastille : ok, attente, alerte, neutre. */
    ton: 'ok' | 'attente' | 'alerte' | 'neutre';
    /** Date utile pour trier (commande, événement, dernière modification…), ISO. */
    date: string | null;
    image: string | null;
    score: number;
}

const STATUTS_EVENEMENT: Record<string, [string, ResultatRecherche['ton']]> = {
    prospect: ['Prospect', 'neutre'],
    propose: ['Proposé', 'attente'],
    confirme: ['Confirmé', 'ok'],
    termine: ['Terminé', 'neutre'],
    annule: ['Annulé', 'alerte'],
    refuse: ['Refusé', 'alerte'],
};

@Injectable()
export class RechercheService {
    constructor(
        private readonly commandes: CommandeService,
        private readonly clients: ClientService,
        private readonly r2: SiteR2Service,
        @InjectRepository(SiteItem) private readonly siteRepo: Repository<SiteItem>,
        @InjectRepository(Evenement) private readonly evenementRepo: Repository<Evenement>,
        @InjectRepository(Bon) private readonly bonRepo: Repository<Bon>,
    ) {}

    /** Cherche partout ; `limite` résultats au plus par type, les meilleurs d'abord. */
    async rechercher(query: string, limite = 6): Promise<ResultatRecherche[]> {
        const q = (query || '').trim();
        if (q.length < 2) return [];

        const [commandes, clients, site, evenements, bons] = await Promise.all([
            this.commandes.rechercherCommandes(q, limite).catch(() => [] as Commande[]),
            this.clients.rechercherClients(q, limite).catch(() => [] as Awaited<ReturnType<ClientService['rechercherClients']>>),
            this.siteRepo.find().catch(() => [] as SiteItem[]),
            this.evenementRepo.find().catch(() => [] as Evenement[]),
            this.bonRepo.find().catch(() => [] as Bon[]),
        ]);

        const resultats: ResultatRecherche[] = [];

        commandes.forEach((c, rang) => {
            const termine = c.statut_commande === StatutCommande.TERMINE;
            const annulee = c.statut_commande === StatutCommande.ANNULEE;
            const client = [c.client?.société, [c.client?.prénom, c.client?.nom].filter(Boolean).join(' ')].filter(Boolean).join(' · ');
            resultats.push({
                type: 'commande',
                id: c.id_commande,
                titre: c.produit || c.description || 'Commande sans intitulé',
                detail: [client || 'Client inconnu', c.prix_final != null ? `${c.prix_final} €` : ''].filter(Boolean).join(' · '),
                etat: annulee ? 'Annulée' : termine ? 'Terminée' : 'En cours',
                ton: annulee ? 'alerte' : termine ? 'neutre' : 'attente',
                date: c.date_commande ? new Date(c.date_commande).toISOString() : null,
                image: null,
                // Les services renvoient déjà les meilleurs en premier : on garde cet ordre.
                score: 1000 - rang,
            });
        });

        clients.forEach((c, rang) => {
            const nom = [c.prénom, c.nom].filter(Boolean).join(' ');
            resultats.push({
                type: 'client',
                id: c.id_client,
                titre: c.société || nom || c.mail || 'Client',
                detail: [c.société ? nom : '', c.mail, c.téléphone, `${c.stats?.nb_commandes ?? 0} commande(s)`].filter(Boolean).join(' · '),
                etat: c.stats?.nb_en_cours ? `${c.stats.nb_en_cours} en cours` : null,
                ton: c.stats?.nb_en_cours ? 'attente' : 'neutre',
                date: c.stats?.derniere_commande ? new Date(c.stats.derniere_commande as any).toISOString() : null,
                image: null,
                score: 1000 - rang,
            });
        });

        const parents = new Map(site.map((i) => [i.id, i]));
        this.meilleurs(site, (i) => {
            const parent = i.parent_id ? parents.get(i.parent_id) : undefined;
            return [i.nom, i.slug, parent?.nom, ...(i.categories ?? []), i.donnees?.['keywords'], i.donnees?.['material'], i.donnees?.['client']]
                .flat()
                .filter((x) => typeof x === 'string')
                .join(' ');
        }, q, limite * 2).forEach(({ item: i, score }) => {
            const parent = i.parent_id ? parents.get(i.parent_id) : undefined;
            const aValider = !!i.a_valider;
            const image = i.images?.[0] ? `${this.r2.publicUrl}/${i.images[0].replace(/\.webp$/, '-sm.webp')}` : null;
            resultats.push({
                type: i.type,
                id: i.id,
                titre: i.nom,
                detail: [parent ? `Modèle de ${parent.nom}` : (i.categories ?? []).join(', '), i.donnees?.['price']].filter(Boolean).join(' · '),
                etat: aValider ? 'À valider' : i.visible ? 'En ligne' : 'Masqué',
                ton: aValider ? 'attente' : i.visible ? 'ok' : 'neutre',
                date: (i.date_modif || i.date_maj) ? new Date(i.date_modif || i.date_maj).toISOString() : null,
                image,
                // À égalité, la collection avant ses modèles.
                score: score + (parent ? 0 : 5),
            });
        });

        this.meilleurs(evenements, (e) => [e.nom, e.lieu, e.adresse, e.contact_nom, e.contact_mail, e.type].filter(Boolean).join(' '), q, limite)
            .forEach(({ item: e, score }) => {
                const [etat, ton] = STATUTS_EVENEMENT[e.statut] ?? [e.statut, 'neutre'];
                const quand = e.date_debut ? new Date(e.date_debut).toLocaleDateString('fr-BE', { day: '2-digit', month: '2-digit', year: 'numeric' }) : 'date à fixer';
                resultats.push({
                    type: 'evenement',
                    id: e.id_evenement,
                    titre: e.nom,
                    detail: [quand, e.lieu].filter(Boolean).join(' · '),
                    etat,
                    ton,
                    date: e.date_debut ? new Date(e.date_debut).toISOString() : null,
                    image: null,
                    score,
                });
            });

        this.meilleurs(bons, (b) => [b.numero, b.intitule, b.prenom, b.nom].filter(Boolean).join(' '), q, limite)
            .forEach(({ item: b, score }) => {
                const expire = !b.utilise && b.date_echeance && new Date(b.date_echeance) < new Date();
                resultats.push({
                    type: 'bon',
                    id: b.id_bon,
                    titre: `${b.numero} · ${b.intitule}`,
                    detail: [[b.prenom, b.nom].filter(Boolean).join(' '), b.valeur != null ? `${b.valeur} €` : ''].filter(Boolean).join(' · '),
                    etat: b.utilise ? 'Utilisé' : expire ? 'Expiré' : 'Actif',
                    ton: b.utilise ? 'neutre' : expire ? 'alerte' : 'ok',
                    date: b.date_creation ? new Date(b.date_creation).toISOString() : null,
                    image: null,
                    score,
                });
            });

        return resultats;
    }

    private meilleurs<T>(liste: T[], texte: (x: T) => string, q: string, limite: number): { item: T; score: number }[] {
        return liste
            .map((item) => ({ item, score: scoreFlexibleSearch(texte(item), q) }))
            .filter((r) => r.score > 0)
            .sort((a, b) => b.score - a.score)
            .slice(0, limite);
    }
}
