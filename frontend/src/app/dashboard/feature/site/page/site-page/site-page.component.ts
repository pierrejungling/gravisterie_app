import { Component, DestroyRef, OnInit, computed, effect, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { HeaderComponent, normalizeSearchText, scoreFlexibleSearch } from '@shared';
import { SiteListeEtatService, SiteStatut, SiteTri } from '../../service/site-liste-etat.service';
import { SiteStatutComponent } from '../../component/site-statut/site-statut.component';
import { SiteApiService } from '../../service/site-api.service';
import { CATEGORIES_SITE, SiteItem, SiteType } from '../../model/site.interface';

@Component({
  selector: 'app-site-page',
  standalone: true,
  imports: [CommonModule, FormsModule, HeaderComponent, SiteStatutComponent],
  templateUrl: './site-page.component.html',
  styleUrl: './site-page.component.scss',
})
export class SitePageComponent implements OnInit {
  private readonly api = inject(SiteApiService);
  private readonly router = inject(Router);
  private readonly memoire = inject(SiteListeEtatService);
  private readonly etatInitial = this.memoire.get();

  readonly items = signal<SiteItem[]>([]);
  readonly loading = signal(true);
  readonly erreur = signal('');
  readonly vue = signal<SiteType>(this.etatInitial.vue);
  readonly categorie = signal(this.etatInitial.categorie);
  readonly recherche = signal(this.etatInitial.recherche);
  /** Ordre de la liste : celui du site (par défaut), dernière modification, dernier ajout ou nom. */
  readonly tri = signal<SiteTri>(this.etatInitial.tri);
  /** Filtre de statut : toutes, hors du site (masquées + à valider), masquées, à valider, en ligne. */
  readonly statut = signal<SiteStatut>(this.etatInitial.statut ?? 'tous');
  readonly statutsDisponibles: { valeur: SiteStatut; label: string }[] = [
    { valeur: 'tous', label: 'Toutes les fiches' },
    { valeur: 'hors', label: 'Hors du site (masquées + à valider)' },
    { valeur: 'masques', label: 'Masquées' },
    { valeur: 'a_valider', label: 'À valider' },
    { valeur: 'en_ligne', label: 'En ligne' },
  ];
  /** Raccourci du bandeau : n'afficher que les brouillons à valider. */
  readonly filtreAValider = computed(() => this.statut() === 'a_valider');

  /** La fiche passe-t-elle le filtre de statut ? */
  private passeStatut(i: SiteItem): boolean {
    switch (this.statut()) {
      case 'hors': return !i.visible || !!i.a_valider;
      case 'masques': return !i.visible;
      case 'a_valider': return !!i.a_valider;
      case 'en_ligne': return i.visible && !i.a_valider;
      default: return true;
    }
  }
  readonly selection = signal<Set<string>>(new Set());
  readonly publication = signal<string>('');

  readonly lotCategorie = signal('');

  readonly afficherModeles = signal(this.etatInitial.afficherModeles);

  readonly trisDisponibles: { valeur: SiteTri; label: string }[] = [
    { valeur: 'site', label: 'Ordre du site' },
    { valeur: 'modif', label: 'Dernière modification' },
    { valeur: 'ajout', label: 'Dernier ajout' },
    { valeur: 'nom', label: 'Nom (A → Z)' },
  ];

  /** Une recherche couvre produits et projets à la fois, comme sur gravisterie.be. */
  readonly enRecherche = computed(() => !!this.recherche().trim());
  /** Liste « mélangée » (les deux types) : recherche ou brouillons à valider. */
  readonly melange = computed(() => this.enRecherche() || this.statut() !== 'tous');
  /** L'ordre du site (pages, glisser-déposer) n'a de sens que sans recherche ni autre tri. */
  readonly ordreSite = computed(() => this.tri() === 'site' && !this.melange());
  readonly nbAValider = computed(() => this.items().filter((i) => i.a_valider).length);
  /** Fiche à laquelle appartient un modèle (collection), par id. */
  private readonly parents = computed(() => new Map(this.items().map((i) => [i.id, i])));

  /** Produits et projets de la vue, chaque collection suivie de ses modèles, dans l'ordre d'affichage du site. */
  readonly courants = computed(() => {
    const type = this.vue();
    const melange = this.melange();
    const parOrdre = (a: SiteItem, b: SiteItem) => (a.type === b.type ? 0 : a.type === 'produit' ? -1 : 1) || a.ordre - b.ordre || a.nom.localeCompare(b.nom);
    const tous = this.items().filter((i) => (melange || i.type === type) && this.passeStatut(i));
    const enfants = new Map<string, SiteItem[]>();
    for (const e of tous.filter((i) => i.parent_id)) enfants.set(e.parent_id!, [...(enfants.get(e.parent_id!) ?? []), e]);
    const sequence: SiteItem[] = [];
    for (const p of tous.filter((i) => !i.parent_id).sort(parOrdre)) {
      sequence.push(p);
      // Les modèles sont masqués par défaut, mais une recherche les retrouve quand même.
      if (this.afficherModeles() || melange) sequence.push(...(enfants.get(p.id) ?? []).sort(parOrdre));
    }
    // Modèles dont la collection n'est pas dans la liste (ex. seul le modèle est à valider).
    const presents = new Set(sequence.map((i) => i.id));
    if (melange) sequence.push(...tous.filter((i) => !presents.has(i.id)));
    return sequence;
  });
  readonly nbModeles = computed(() => this.items().filter((i) => !!i.parent_id).length);
  readonly nbProduits = computed(() => this.items().filter((i) => i.type === 'produit' && !i.parent_id).length);
  readonly nbProjets = computed(() => this.items().filter((i) => i.type === 'projet' && !i.parent_id).length);

  /** Catégories de la vue : connues + celles réellement utilisées. */
  readonly categoriesVue = computed(() => {
    const connues = this.melange()
      ? []
      : CATEGORIES_SITE[this.vue()].map((c) => c.valeur);
    const utilisees = this.courants().flatMap((i) => this.categoriesDe(i));
    return [...new Set([...connues, ...utilisees])];
  });

  /** Un modèle prend les catégories de sa collection. */
  categoriesDe(i: SiteItem): string[] {
    return i.parent_id ? (this.parents().get(i.parent_id)?.categories ?? []) : i.categories;
  }

  collectionDe(i: SiteItem): string {
    return i.parent_id ? (this.parents().get(i.parent_id)?.nom ?? '') : '';
  }

  /** Texte cherché pour une fiche : nom, identifiant, collection, catégories, mots-clés, matière, client. */
  private texteFiche(i: SiteItem): string {
    const d = i.donnees ?? {};
    return [i.nom, i.slug, this.collectionDe(i), ...this.categoriesDe(i).map((c) => `${c} ${this.libelle(c)}`), d['keywords'], d['material'], d['client']]
      .flat()
      .filter((x) => typeof x === 'string')
      .join(' ');
  }

  readonly visibles = computed(() => {
    const cat = this.categorie();
    const q = normalizeSearchText(this.recherche());
    let liste = this.courants().filter((i) => cat === 'toutes' || this.categoriesDe(i).includes(cat));
    if (q) {
      const notes = liste
        .map((i, rang) => ({ i, rang, score: q.length < 2 ? (normalizeSearchText(this.texteFiche(i)).includes(q) ? 1 : 0) : scoreFlexibleSearch(this.texteFiche(i), q) }))
        .filter((e) => e.score > 0);
      // Sans tri choisi, les meilleures correspondances d'abord.
      if (this.tri() === 'site') notes.sort((a, b) => b.score - a.score || a.rang - b.rang);
      liste = notes.map((e) => e.i);
    }
    const date = (v?: string) => (v ? new Date(v).getTime() : 0);
    switch (this.tri()) {
      case 'modif': return [...liste].sort((a, b) => date(b.date_modif ?? b.date_maj) - date(a.date_modif ?? a.date_maj));
      case 'ajout': return [...liste].sort((a, b) => date(b.date_creation ?? b.date_maj) - date(a.date_creation ?? a.date_maj) || date(b.date_modif ?? b.date_maj) - date(a.date_modif ?? a.date_maj));
      case 'nom': return [...liste].sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
      default: return liste;
    }
  });

  readonly nbProduitsVisibles = computed(() => this.visibles().filter((i) => i.type === 'produit').length);
  readonly nbProjetsVisibles = computed(() => this.visibles().filter((i) => i.type === 'projet').length);

  /**
   * Pagination du site, selon le filtre de catégorie choisi (comme sur gravisterie.be) :
   * 12 fiches par page ; en boutique sur « Toutes », la page 1 n'en montre que 9 car le bloc Gravitag prend 3 places ;
   * en projets, « Gravures & Expérimentations » est ajouté à la fin de la page 1 sans compter dans les 12.
   * Les fiches masquées et les modèles de collection n'ont pas de page.
   */
  readonly pagesSite = computed(() => {
    const cat = this.categorie();
    const produit = this.vue() === 'produit';
    const taille = 12;
    const sur = this.courants().filter((i) => !i.parent_id && i.visible && (cat === 'toutes' || i.categories.includes(cat)));
    const speciale = produit ? null : sur.find((i) => i.slug === 'badges-gravures') ?? null;
    const normales = sur.filter((i) => i !== speciale);
    const premiere = produit && cat === 'toutes' ? taille - 3 : taille;
    const pages = new Map<string, { page: number; note?: string }>();
    normales.forEach((i, r) => pages.set(i.id, { page: r < premiere ? 1 : 2 + Math.floor((r - premiere) / taille) }));
    if (speciale) pages.set(speciale.id, { page: 1, note: 'ajouté en fin de page 1' });
    const nb = normales.length ? (pages.get(normales[normales.length - 1].id)?.page ?? 1) : speciale ? 1 : 0;
    return { pages, nb, gravitag: produit && cat === 'toutes' };
  });

  /** Cartes affichées, avec le numéro de page du site et le repère de début de page. */
  readonly affichage = computed(() => {
    const { pages } = this.pagesSite();
    const recherche = !this.ordreSite();
    let derniere = 0;
    return this.visibles().map((i) => {
      const info = i.parent_id || this.melange() ? undefined : pages.get(i.id);
      const debut = !recherche && !!info && info.page !== derniere && !info.note;
      if (debut && info) derniere = info.page;
      return { i, page: info?.page ?? null, note: info?.note ?? null, debut };
    });
  });

  constructor() {
    // Chaque changement de filtre est mémorisé pour le retour depuis une fiche.
    effect(() => {
      this.memoire.set({
        vue: this.vue(),
        categorie: this.categorie(),
        recherche: this.recherche(),
        tri: this.tri(),
        afficherModeles: this.afficherModeles(),
        statut: this.statut(),
      });
    });
    // Position dans la liste : mémorisée pendant le défilement (au départ de la page, le routeur a déjà remis en haut).
    let attente = 0;
    const suivre = () => {
      if (this.restauration) return;
      cancelAnimationFrame(attente);
      attente = requestAnimationFrame(() => this.memoire.set({ scroll: window.scrollY }));
    };
    window.addEventListener('scroll', suivre, { passive: true });
    inject(DestroyRef).onDestroy(() => {
      window.removeEventListener('scroll', suivre);
      cancelAnimationFrame(attente);
    });
  }

  ngOnInit(): void {
    this.charger(true);
  }

  charger(restaurerScroll = false): void {
    this.api.liste().subscribe((liste) => {
      this.loading.set(false);
      if (liste) this.items.set(liste);
      else this.erreur.set('Impossible de charger les fiches du site.');
      if (restaurerScroll) this.restaurerScroll();
    });
  }

  /** Revient à l'endroit où l'on était avant d'ouvrir une fiche (après le rendu de la grille). */
  /** Vrai pendant la remise en place : les défilements du routeur et du rendu ne sont pas mémorisés. */
  private restauration = false;

  private restaurerScroll(): void {
    const y = this.memoire.get().scroll;
    if (!y) return;
    this.restauration = true;
    let essais = 0;
    const viser = () => {
      window.scrollTo({ top: y, behavior: 'instant' as ScrollBehavior });
      // La grille et les vignettes s'affichent peu à peu, et le routeur peut remettre en haut : on vise jusqu'à tenir.
      if ((Math.abs(window.scrollY - y) > 4 || essais < 4) && essais++ < 30) setTimeout(viser, 50);
      else this.restauration = false;
    };
    requestAnimationFrame(viser);
  }

  choisirTri(tri: SiteTri): void {
    this.tri.set(tri);
  }

  libelleStatut(): string {
    return this.statutsDisponibles.find((t) => t.valeur === this.statut())?.label.toLowerCase() ?? '';
  }

  choisirStatut(statut: SiteStatut): void {
    this.statut.set(statut);
    this.categorie.set('toutes');
    this.selection.set(new Set());
  }

  basculerAValider(): void {
    this.statut.set(this.filtreAValider() ? 'tous' : 'a_valider');
    this.categorie.set('toutes');
    this.selection.set(new Set());
  }

  /** Valide un brouillon : il part sur le site à la prochaine publication (quelques secondes). */
  valider(i: SiteItem, event?: Event): void {
    event?.stopPropagation();
    this.api.modifier(i.id, { a_valider: false }).subscribe((maj) => {
      if (maj) this.remplacer(maj);
      else this.erreur.set(`« ${i.nom} » n'a pas pu être validé.`);
    });
  }

  validerLot(): void {
    this.modifierLot(() => ({ a_valider: false }));
  }

  libelleType(i: SiteItem): string {
    return i.type === 'produit' ? 'Produit' : 'Projet';
  }

  libelle(valeur: string): string {
    const c = [...CATEGORIES_SITE.produit, ...CATEGORIES_SITE.projet].find((x) => x.valeur === valeur);
    return c ? c.label : valeur;
  }

  changerVue(v: SiteType): void {
    this.vue.set(v);
    this.statut.set('tous');
    this.categorie.set('toutes');
    this.selection.set(new Set());
  }

  compte(cat: string): number {
    return cat === 'toutes' ? this.courants().length : this.courants().filter((i) => this.categoriesDe(i).includes(cat)).length;
  }

  vignette(i: SiteItem): string {
    const u = i.imagesUrl?.[0];
    return u ? u.replace(/\.webp$/, '-sm.webp') : '';
  }

  // ---------- Sélection et actions groupées ----------

  basculer(i: SiteItem): void {
    const s = new Set(this.selection());
    s.has(i.id) ? s.delete(i.id) : s.add(i.id);
    this.selection.set(s);
  }

  toutSelectionner(): void {
    const ids = this.visibles().map((i) => i.id);
    this.selection.set(this.selection().size === ids.length ? new Set() : new Set(ids));
  }

  ajouterCategorieAuLot(): void {
    const cat = this.lotCategorie().trim();
    if (!cat) return;
    this.modifierLot((i) => ({ categories: [...new Set([...i.categories, cat])] }));
    this.lotCategorie.set('');
  }

  deplacerLot(): void {
    const cat = this.lotCategorie().trim();
    if (!cat) return;
    this.modifierLot(() => ({ categories: [cat] }));
    this.lotCategorie.set('');
  }

  masquerLot(visible: boolean): void {
    this.modifierLot(() => ({ visible }));
  }

  private modifierLot(f: (i: SiteItem) => Partial<SiteItem>): void {
    const cibles = this.items().filter((i) => this.selection().has(i.id));
    let restant = cibles.length;
    cibles.forEach((i) => {
      this.api.modifier(i.id, f(i) as any).subscribe((maj) => {
        if (maj) this.remplacer(maj);
        if (--restant === 0) this.selection.set(new Set());
      });
    });
  }

  private remplacer(maj: SiteItem): void {
    this.items.update((l) => l.map((i) => (i.id === maj.id ? maj : i)));
  }

  publier(): void {
    this.publication.set('Publication…');
    this.api.publier().subscribe((r) => {
      this.publication.set(r ? `Site mis à jour : ${r.produits} produits, ${r.projets} projets.` : 'La publication a échoué (R2 non configuré ?).');
      setTimeout(() => this.publication.set(''), 6000);
    });
  }

  ouvrir(i: SiteItem): void {
    this.memoire.set({ scroll: window.scrollY });
    this.router.navigate(['/dashboard', 'site', i.id]);
  }

  ouvrirCreation(): void {
    this.router.navigate(['/dashboard', 'site', 'nouveau'], { queryParams: { type: this.vue() } });
  }

  // ---------- Réorganiser par glisser-déposer ----------

  readonly glisse = signal<string | null>(null);
  readonly cible = signal<string | null>(null);

  /** On ne déplace une fiche qu'à l'intérieur de son groupe : les produits entre eux, ou les modèles d'une même collection. */
  private memeGroupe(a: SiteItem, b: SiteItem): boolean {
    return a.type === b.type && (a.parent_id ?? null) === (b.parent_id ?? null);
  }

  debutGlisser(i: SiteItem, event: DragEvent): void {
    this.glisse.set(i.id);
    event.dataTransfer?.setData('text/plain', i.id);
    if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
  }

  survolGlisser(i: SiteItem, event: DragEvent): void {
    const source = this.items().find((x) => x.id === this.glisse());
    if (!source || source.id === i.id || !this.memeGroupe(source, i)) return;
    event.preventDefault();
    this.cible.set(i.id);
  }

  finGlisser(): void {
    this.glisse.set(null);
    this.cible.set(null);
  }

  deposer(i: SiteItem, event: DragEvent): void {
    event.preventDefault();
    const source = this.items().find((x) => x.id === this.glisse());
    this.finGlisser();
    if (!source || source.id === i.id || !this.memeGroupe(source, i)) return;
    const groupe = this.items()
      .filter((x) => this.memeGroupe(source, x))
      .sort((a, b) => a.ordre - b.ordre || a.nom.localeCompare(b.nom));
    const ids = groupe.map((x) => x.id);
    const depuis = ids.indexOf(source.id);
    const vers = ids.indexOf(i.id);
    ids.splice(depuis, 1);
    ids.splice(vers, 0, source.id);
    // Affichage immédiat, puis enregistrement (le serveur numérote dans cet ordre).
    const rang = new Map(ids.map((id, n) => [id, n + 1]));
    this.items.update((l) => l.map((x) => (rang.has(x.id) ? { ...x, ordre: rang.get(x.id)! } : x)));
    this.api.ordre(ids).subscribe((ok) => {
      if (!ok) {
        this.erreur.set("L'ordre n'a pas pu être enregistré.");
        this.charger();
      }
    });
  }
}
