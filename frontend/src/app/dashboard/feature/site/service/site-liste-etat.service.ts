import { Injectable } from '@angular/core';
import { SiteType } from '../model/site.interface';

export type SiteTri = 'site' | 'modif' | 'ajout' | 'nom';

/** Ce que l'on retrouve en revenant sur la liste du site : onglet, recherche, filtre, tri et position. */
export interface SiteListeEtat {
  vue: SiteType;
  categorie: string;
  recherche: string;
  tri: SiteTri;
  afficherModeles: boolean;
  aValider: boolean;
  scroll: number;
}

const CLE = 'gv-site-liste';

/** Mémorise l'état de la liste du module Site (session de l'onglet, survit au rechargement). */
@Injectable({ providedIn: 'root' })
export class SiteListeEtatService {
  private etat: SiteListeEtat = this.lire();

  get(): SiteListeEtat {
    return { ...this.etat };
  }

  set(partiel: Partial<SiteListeEtat>): void {
    this.etat = { ...this.etat, ...partiel };
    try {
      sessionStorage.setItem(CLE, JSON.stringify(this.etat));
    } catch {
      // stockage indisponible : l'état reste en mémoire
    }
  }

  private lire(): SiteListeEtat {
    const defaut: SiteListeEtat = { vue: 'produit', categorie: 'toutes', recherche: '', tri: 'site', afficherModeles: false, aValider: false, scroll: 0 };
    try {
      return { ...defaut, ...JSON.parse(sessionStorage.getItem(CLE) || '{}') };
    } catch {
      return defaut;
    }
  }
}
