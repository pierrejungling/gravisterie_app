import { Component, inject, computed, signal, effect, ViewChild, ElementRef, DestroyRef, HostListener, NgZone, AfterViewInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router, RouterModule, NavigationEnd } from '@angular/router';
import { AppRoutes, AppNode, ThemeService } from '@shared';
import { TokenService, ApiService, ApiURI, AuthSessionService, RealtimeService } from '@api';
import { filter, debounceTime, distinctUntilChanged, switchMap, catchError, map, finalize } from 'rxjs/operators';
import { Subject, of } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { SafeSvgPipe } from './safe-svg.pipe';
import { LigneDuJourComponent } from '../deco/ligne-du-jour.component';
import { OngletsCommandesComponent } from '../../../dashboard/feature/commande/component/onglets-commandes/onglets-commandes.component';
import { CommandeOngletsService } from '../../../dashboard/feature/commande/service/commande-onglets.service';

/** Une ligne de la recherche globale (même forme que le serveur, GET /recherche). */
export type TypeResultat = 'commande' | 'client' | 'produit' | 'projet' | 'evenement' | 'bon';
export interface ResultatRecherche {
  type: TypeResultat;
  id: string;
  titre: string;
  detail: string;
  etat: string | null;
  ton: 'ok' | 'attente' | 'alerte' | 'neutre';
  date: string | null;
  image: string | null;
  score: number;
}

/** Ordre et libellés des familles de résultats. */
const FAMILLES: { type: TypeResultat; label: string; court: string }[] = [
  { type: 'commande', label: 'Commandes', court: 'Commande' },
  { type: 'client', label: 'Clients', court: 'Client' },
  { type: 'produit', label: 'Produits du site', court: 'Produit' },
  { type: 'projet', label: 'Projets du site', court: 'Projet' },
  { type: 'evenement', label: 'Événements', court: 'Événement' },
  { type: 'bon', label: 'Bons cadeaux', court: 'Bon' },
];

interface NavItem {
  label: string;
  path: string[];
  match: string;
  exact?: boolean;
  icon: string;
}

@Component({
  selector: 'app-header',
  standalone: true,
  imports: [CommonModule, RouterModule, SafeSvgPipe, OngletsCommandesComponent, LigneDuJourComponent],
  templateUrl: './header.component.html',
  styleUrl: './header.component.scss'
})
export class HeaderComponent implements AfterViewInit {
  logoLoaded = false;
  logoError = false;
  private readonly tokenService: TokenService = inject(TokenService);
  private readonly authSession: AuthSessionService = inject(AuthSessionService);
  private readonly apiService: ApiService = inject(ApiService);
  private readonly realtime = inject(RealtimeService);
  private readonly themeService: ThemeService = inject(ThemeService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly ongletsCommandes = inject(CommandeOngletsService);
  private readonly searchInput$ = new Subject<string>();
  private readonly searchMinLength = 2;
  private readonly searchMaxResults = 8;
  readonly familles = FAMILLES;
  
  /** Entrées du menu (ordinateur : menu latéral ; téléphone : barre du bas + « Plus »). */
  readonly navItems: NavItem[] = [
    {
      label: 'Accueil',
      path: ['/dashboard'],
      match: '/dashboard',
      exact: true,
      icon: '<path d="M3 20 9.5 9l3.5 5 2.5-3.5L21 20z"/><path d="M12 3v4" stroke-dasharray="1.5 1.5"/>',
    },
    {
      label: 'En cours',
      path: ['/dashboard', 'commandes', 'en-cours'],
      match: '/dashboard/commandes/en-cours',
      icon: '<rect x="3" y="4" width="7" height="16"/><rect x="14" y="4" width="7" height="10"/>',
    },
    {
      label: 'Terminées',
      path: ['/dashboard', 'commandes', 'terminees'],
      match: '/dashboard/commandes/terminees',
      icon: '<path d="M4 12.5 9 17.5 20 6.5"/>',
    },
    {
      label: 'Nouvelle',
      path: ['/dashboard', 'commandes', 'nouvelle'],
      match: '/dashboard/commandes/nouvelle',
      icon: '<path d="M12 5v14M5 12h14"/>',
    },
    {
      label: 'Clients',
      path: ['/dashboard', 'clients'],
      match: '/dashboard/clients',
      icon: '<circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><path d="M16 4.5a3.2 3.2 0 0 1 0 6.4M18 14c1.9.8 3 2.9 3 6"/>',
    },
    {
      label: 'Événements',
      path: ['/dashboard', 'evenements'],
      match: '/dashboard/evenements',
      icon: '<rect x="3.5" y="5" width="17" height="15"/><path d="M3.5 10h17M8 3v4M16 3v4"/><circle cx="12" cy="15" r="1.6"/>',
    },
    {
      label: 'Site web',
      path: ['/dashboard', 'site'],
      match: '/dashboard/site',
      icon: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.5 2.6 2.5 14.4 0 17M12 3.5c-2.5 2.6-2.5 14.4 0 17"/>',
    },
    {
      label: 'Bons',
      path: ['/dashboard', 'bons'],
      match: '/dashboard/bons',
      icon: '<rect x="3" y="7" width="18" height="12"/><path d="M12 7v12M3 12h18"/>',
    },
  ];

  /** Téléphone : « Clients » dans la barre du bas, le reste dans « Plus » (sauf Nouvelle, déjà le bouton +). */
  readonly clientsItem = this.navItems.find((item) => item.match === '/dashboard/clients')!;
  readonly moreItems = this.navItems.filter((item) => ['/dashboard/commandes/terminees', '/dashboard/evenements', '/dashboard/site', '/dashboard/bons'].includes(item.match));

  readonly iconSettings = '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2"/>';
  readonly iconLogout = '<path d="M15 4h4v16h-4"/><path d="M10 8l-4 4 4 4M6 12h11"/>';

  readonly todayLabel = new Date().toLocaleDateString('fr-FR', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' });
  /** Timecode HH:MM:SS.mmm, mis à jour hors détection de changements (aucun coût pour Angular). */
  @ViewChild('timecode') private timecodeRef?: ElementRef<HTMLElement>;
  private readonly zone = inject(NgZone);
  private timecodeFrame = 0;

  ngAfterViewInit(): void {
    this.zone.runOutsideAngular(() => {
      const pad = (n: number, l = 2) => String(n).padStart(l, '0');
      const tick = () => {
        const el = this.timecodeRef?.nativeElement;
        if (el) {
          const d = new Date();
          el.textContent = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`;
        }
        this.timecodeFrame = requestAnimationFrame(tick);
      };
      tick();
    });
    this.destroyRef.onDestroy(() => cancelAnimationFrame(this.timecodeFrame));
  }

  readonly shortcutLabel = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? '⌘K' : 'Ctrl K';
  moreOpen = signal<boolean>(false);

  // Signal pour le thème actuel
  isDarkMode = computed(() => this.themeService.isDarkMode());
  
  // Logo carré (PNG transparents, noms sans espace ni accent) : noir le jour, blanc la nuit
  logoPath = computed(() => this.themeService.isDarkMode()
    ? 'assets/images/Logo/logo-carre-blanc.svg'
    : 'assets/images/Logo/logo-carre-noir.svg');

  // Signal computed pour l'authentification (réactif)
  isAuthenticated = computed(() => {
    const token = this.tokenService.token();
    return !token.isEmpty && token.token.trim().length > 0;
  });

  // Signal pour suivre la route actuelle
  currentRoute = signal<string>('');
  searchQuery = signal<string>('');
  searchFocused = signal<boolean>(false);
  searchLoading = signal<boolean>(false);
  searchOpen = signal<boolean>(false);
  searchResults = signal<ResultatRecherche[]>([]);
  /** Famille affichée (« tout » par défaut) et ordre des résultats, mémorisés entre deux recherches. */
  searchFamille = signal<TypeResultat | 'tout'>((localStorage.getItem('gv-recherche-famille') as TypeResultat | 'tout') || 'tout');
  searchTri = signal<'pertinence' | 'recent'>(localStorage.getItem('gv-recherche-tri') === 'recent' ? 'recent' : 'pertinence');
  /** Ligne surlignée au clavier (flèches haut et bas). */
  searchActif = signal<number>(0);

  /** Nombre de résultats par famille, pour les puces de filtre. */
  searchCompteurs = computed(() => {
    const m = new Map<string, number>();
    for (const r of this.searchResults()) m.set(r.type, (m.get(r.type) ?? 0) + 1);
    return m;
  });

  /** Groupes affichés : par famille (pertinence) ou une seule liste du plus récent au plus ancien. */
  searchGroupes = computed(() => {
    const famille = this.searchFamille();
    const liste = this.searchResults().filter((r) => famille === 'tout' || r.type === famille);
    if (this.searchTri() === 'recent') {
      const triee = [...liste].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
      return triee.length ? [{ label: 'Du plus récent au plus ancien', resultats: triee }] : [];
    }
    return FAMILLES
      .map((f) => ({ label: f.label, resultats: liste.filter((r) => r.type === f.type).sort((a, b) => b.score - a.score) }))
      .filter((g) => g.resultats.length > 0);
  });

  /** Résultats dans l'ordre affiché, pour la navigation au clavier. */
  searchAplatis = computed(() => this.searchGroupes().flatMap((g) => g.resultats));

  @ViewChild('searchInput') searchInput?: ElementRef<HTMLInputElement>;
  showBackButton = computed(() => {
    if (!this.isAuthenticated()) return false;
    const route = this.currentRoute();
    // Afficher le bouton retour si on n'est pas sur la page d'accueil du dashboard
    return route !== `/${AppNode.AUTHENTICATED}` && route !== `/${AppNode.AUTHENTICATED}/`;
  });

  showSearchBar = computed(() => {
    if (!this.isAuthenticated()) return false;
    const route = this.normalizeRoute(this.currentRoute());
    return !route.startsWith(AppRoutes.PUBLIC);
  });

  showSearchResults = computed(() => {
    if (!this.searchOpen()) return false;
    return this.searchQuery().trim().length > 0 || this.searchLoading();
  });
  
  constructor(private router: Router) {
    // Écouter les changements de route
    this.router.events
      .pipe(filter(event => event instanceof NavigationEnd))
      .subscribe((event: any) => {
        this.currentRoute.set(event.url);
      });
    
    // Initialiser avec la route actuelle
    this.currentRoute.set(this.router.url);

    this.searchInput$
      .pipe(
        debounceTime(300),
        distinctUntilChanged(),
        switchMap((query) => {
          const trimmed = query.trim();
          if (trimmed.length < this.searchMinLength) {
            this.searchLoading.set(false);
            this.searchResults.set([]);
            return of([] as ResultatRecherche[]);
          }

          this.searchLoading.set(true);
          return this.apiService.getWithQuery(ApiURI.RECHERCHE_GLOBALE, {
            q: trimmed,
            limit: this.searchMaxResults,
          }).pipe(
            map((response) => (response.result && response.data ? response.data as ResultatRecherche[] : [])),
            catchError((error) => {
              console.error('Erreur lors de la recherche :', error);
              return of([] as ResultatRecherche[]);
            }),
            finalize(() => this.searchLoading.set(false)),
          );
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((results) => {
        this.searchResults.set(results);
        this.searchActif.set(0);
      });

    this.realtime.on('commande', 'site', 'evenement', 'bon', 'client')
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.refreshOpenSearch());

    // Décale le contenu des pages pour laisser la place au menu
    effect(() => {
      document.body.classList.toggle('gv-shell', this.isAuthenticated());
      // Hauteur de la barre d'onglets des commandes : décale le contenu quand elle est affichée.
      const onglets = this.isAuthenticated() && this.ongletsCommandes.visible();
      document.body.classList.toggle('gv-has-tabs', onglets);
    });
  }

  /** Ctrl+K / Cmd+K : ouvre la recherche de commande. Échap : ferme. */
  @HostListener('document:keydown', ['$event'])
  onGlobalKeydown(event: KeyboardEvent): void {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      if (!this.showSearchBar()) return;
      event.preventDefault();
      if (!this.searchOpen()) {
        this.toggleSearch();
      }
      return;
    }
    if (event.key === 'Escape') {
      if (this.searchOpen()) this.toggleSearch();
      if (this.moreOpen()) this.moreOpen.set(false);
    }
  }

  isNavActive(item: NavItem): boolean {
    const route = this.normalizeRoute(this.currentRoute());
    if (item.exact) {
      return route === item.match || route === `${item.match}/`;
    }
    // Le détail d'une commande reste rattaché à « En cours »
    if (item.match === '/dashboard/commandes/en-cours' && route.startsWith('/dashboard/commandes/detail/')) {
      return true;
    }
    return route.startsWith(item.match);
  }

  isSettingsActive(): boolean {
    return this.normalizeRoute(this.currentRoute()).startsWith('/dashboard/settings');
  }

  navigate(item: NavItem): void {
    this.router.navigate(item.path);
  }

  goToNouvelleCommande(): void {
    this.router.navigate(['/dashboard', 'commandes', 'nouvelle']);
  }

  toggleMore(): void {
    this.moreOpen.set(!this.moreOpen());
  }
  
  logout(): void {
    this.authSession.clearPersistedRoutes();
    this.tokenService.setToken({ token: '', refreshToken: '', isEmpty: true });
    localStorage.removeItem('currentUser');

    this.router.navigate([AppRoutes.SIGN_IN]);
  }

  goToSettings(): void {
    this.router.navigate(['/dashboard/settings']);
  }

  goBack(): void {
    const route = this.normalizeRoute(this.currentRoute());

    // Nouvelle commande -> dashboard
    if (route.startsWith(AppRoutes.NOUVELLE_COMMANDE)) {
      this.router.navigate([AppRoutes.AUTHENTICATED]);
      return;
    }

    // Commandes en cours -> dashboard
    if (route.startsWith(AppRoutes.COMMANDES_EN_COURS)) {
      this.router.navigate([AppRoutes.AUTHENTICATED]);
      return;
    }

    // Commandes terminées/annulées -> dashboard
    if (route.startsWith(`/${AppNode.AUTHENTICATED}/${AppNode.COMMANDES}/${AppNode.COMMANDES_TERMINEES}`)) {
      this.router.navigate([AppRoutes.AUTHENTICATED]);
      return;
    }

    // Détail commande -> retour selon provenance
    if (route.startsWith(`/${AppNode.AUTHENTICATED}/${AppNode.COMMANDES}/detail/`)) {
      try {
        const returnPage = sessionStorage.getItem('detail-return-page');
        if (returnPage === 'terminees') {
          this.router.navigate([AppRoutes.AUTHENTICATED, 'commandes', 'terminees']);
          return;
        }
      } catch {
        // ignorer
      }
      this.router.navigate([AppRoutes.AUTHENTICATED, 'commandes', 'en-cours']);
      return;
    }

    // Par défaut, utiliser l'historique du navigateur
    window.history.back();
  }

  goToDashboard(): void {
    this.router.navigate([AppRoutes.AUTHENTICATED]);
  }

  onSearchInput(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.searchQuery.set(value);
    this.searchInput$.next(value);
  }

  private refreshOpenSearch(): void {
    const trimmed = this.searchQuery().trim();
    if (!this.searchOpen() || trimmed.length < this.searchMinLength) {
      return;
    }
    this.searchLoading.set(true);
    this.apiService.getWithQuery(ApiURI.RECHERCHE_GLOBALE, {
      q: trimmed,
      limit: this.searchMaxResults,
    }).subscribe({
      next: (response) => {
        this.searchResults.set(response.result && response.data ? response.data as ResultatRecherche[] : []);
        this.searchLoading.set(false);
      },
      error: () => this.searchLoading.set(false),
    });
  }

  onSearchFocus(): void {
    this.searchFocused.set(true);
    const query = this.searchQuery().trim();
    if (query.length >= this.searchMinLength) {
      this.searchInput$.next(query);
    }
  }

  onSearchBlur(): void {
    setTimeout(() => {
      this.searchFocused.set(false);
    }, 150);
  }

  onSearchEnter(event: Event): void {
    event.preventDefault();
    const liste = this.searchAplatis();
    const choix = liste[Math.min(this.searchActif(), liste.length - 1)];
    if (choix) this.onSelectResultat(choix);
  }

  /** Flèches haut et bas : déplacent la ligne surlignée et la gardent visible. */
  onSearchArrow(event: Event, sens: 1 | -1): void {
    const n = this.searchAplatis().length;
    if (!n) return;
    event.preventDefault();
    this.searchActif.set((this.searchActif() + sens + n) % n);
    setTimeout(() => document.querySelector('.header__search-item.is-actif')?.scrollIntoView({ block: 'nearest' }));
  }

  choisirFamille(famille: TypeResultat | 'tout'): void {
    this.searchFamille.set(famille);
    this.searchActif.set(0);
    localStorage.setItem('gv-recherche-famille', famille);
    this.focusSearchInput();
  }

  choisirTri(tri: 'pertinence' | 'recent'): void {
    this.searchTri.set(tri);
    this.searchActif.set(0);
    localStorage.setItem('gv-recherche-tri', tri);
    this.focusSearchInput();
  }

  libelleType(type: TypeResultat): string {
    return FAMILLES.find((f) => f.type === type)?.court ?? type;
  }

  dateResultat(r: ResultatRecherche): string {
    if (!r.date) return '';
    const d = new Date(r.date);
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' });
  }

  onSelectResultat(r: ResultatRecherche): void {
    this.searchFocused.set(false);
    this.searchOpen.set(false);
    this.searchQuery.set('');
    this.searchResults.set([]);
    const base = AppRoutes.AUTHENTICATED;
    switch (r.type) {
      case 'commande': this.router.navigate([base, 'commandes', 'detail', r.id]); break;
      case 'client': this.router.navigate([base, 'clients', r.id]); break;
      case 'produit':
      case 'projet': this.router.navigate([base, 'site', r.id]); break;
      case 'evenement': this.router.navigate([base, 'evenements', r.id]); break;
      case 'bon': this.router.navigate([base, 'bons'], { queryParams: { bon: r.id } }); break;
    }
  }

  toggleSearch(): void {
    const nextState = !this.searchOpen();
    this.searchOpen.set(nextState);
    if (nextState) {
      this.onSearchFocus();
      this.focusSearchInput();
      return;
    }
    this.searchQuery.set('');
    this.searchResults.set([]);
  }

  private focusSearchInput(attempt: number = 0): void {
    const input = this.searchInput?.nativeElement;
    if (input) {
      try {
        input.focus({ preventScroll: true });
      } catch {
        input.focus();
      }
      return;
    }
    if (attempt < 5) {
      setTimeout(() => this.focusSearchInput(attempt + 1), 50);
    }
  }

  onLogoLoad(): void {
    this.logoLoaded = true;
    this.logoError = false;
  }

  onLogoError(): void {
    // Pas de nouvel essai en boucle : on affiche le nom en texte
    this.logoError = true;
    this.logoLoaded = false;
  }

  showTextFallback(): boolean {
    return this.logoError;
  }

  toggleTheme(): void {
    this.themeService.toggleTheme();
  }

  private normalizeRoute(route: string): string {
    return route.split('?')[0].split('#')[0];
  }
}
