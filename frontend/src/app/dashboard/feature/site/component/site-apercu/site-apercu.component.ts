import { Component, EventEmitter, HostListener, Input, OnChanges, Output, inject, signal } from '@angular/core';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { ThemeService } from '@shared';
import { SiteApiService } from '../../service/site-api.service';
import { SiteItem } from '../../model/site.interface';

/**
 * Aperçu sans quitter l'app : la vraie page du site (boutique ou projets), servie avec les données de l'app,
 * dans un cadre isolé. « Carte seule » montre uniquement la fiche ; « Page complète » la montre parmi les autres.
 */
@Component({
  selector: 'app-site-apercu',
  standalone: true,
  template: `
    <div class="ap" role="dialog" aria-modal="true" aria-label="Aperçu sur le site">
      <div class="ap__fond" (click)="fermer.emit()"></div>
      <div class="ap__fenetre" [class.is-mobile]="appareil() === 'mobile'">
        <header class="ap__tete">
          <strong class="ap__titre">Aperçu · {{ item.nom }}</strong>
          <div class="ap__seg" role="group" aria-label="Contenu">
            <button type="button" [class.is-on]="seule()" (click)="choisir(true)">Carte seule</button>
            <button type="button" [class.is-on]="!seule()" (click)="choisir(false)">Page complète</button>
          </div>
          <div class="ap__seg" role="group" aria-label="Écran">
            <button type="button" [class.is-on]="appareil() === 'ordi'" (click)="appareil.set('ordi')">Ordinateur</button>
            <button type="button" [class.is-on]="appareil() === 'mobile'" (click)="appareil.set('mobile')">Téléphone</button>
          </div>
          <button type="button" class="ap__fermer" (click)="fermer.emit()" aria-label="Fermer l'aperçu">✕</button>
        </header>
        <p class="ap__note">
          Avec les données enregistrées de l'app@if (item.a_valider || !item.visible) { (la fiche y est montrée même si elle n'est pas encore en ligne)}. Clique sur la carte pour ouvrir la fiche comme sur le site.
        </p>
        <div class="ap__cadre">
          @if (erreur()) {
            <div class="ap__etat">{{ erreur() }}</div>
          } @else if (!html()) {
            <div class="ap__etat">Préparation de l'aperçu…</div>
          } @else {
            <iframe [srcdoc]="html()" sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox" title="Aperçu du site" loading="eager"></iframe>
          }
        </div>
      </div>
    </div>
  `,
  styles: [`
    .ap { position: fixed; inset: 0; z-index: 1200; display: grid; place-items: center; padding: max(1rem, env(safe-area-inset-top, 0px)) 1rem max(1rem, env(safe-area-inset-bottom, 0px)); }
    .ap__fond { position: absolute; inset: 0; background: rgba(0, 0, 0, 0.55); backdrop-filter: blur(2px); animation: ap-fondu 180ms ease-out; }
    .ap__fenetre {
      position: relative;
      width: min(1280px, 100%);
      height: min(900px, 100%);
      display: flex;
      flex-direction: column;
      background: var(--gv-pop);
      -webkit-backdrop-filter: var(--gv-pop-blur);
      backdrop-filter: var(--gv-pop-blur);
      border: 1px solid var(--gv-line-strong);
      box-shadow: 0 24px 60px rgba(0, 0, 0, 0.35);
      transform-origin: 50% 40%;
      animation: ap-entree 200ms cubic-bezier(0.23, 1, 0.32, 1);
    }
    .ap__tete { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem 0.8rem; padding: 0.7rem 0.8rem 0.4rem; }
    .ap__titre { flex: 1 1 200px; min-width: 0; font-family: var(--font-title); font-size: 0.78rem; letter-spacing: 0.14em; text-transform: uppercase; color: var(--gv-accent); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .ap__seg { display: inline-flex; border: 1px solid var(--gv-line); border-radius: 999px; overflow: hidden; }
    .ap__seg button { border: 0; background: transparent; color: var(--gv-muted); font: inherit; font-size: 0.76rem; padding: 0.28rem 0.7rem; cursor: pointer; transition: background-color 140ms ease, color 140ms ease; }
    .ap__seg button.is-on { background: var(--gv-accent-soft); color: var(--gv-accent); }
    .ap__fermer { width: 34px; height: 34px; border: 1px solid var(--gv-line); background: transparent; color: var(--gv-ink); cursor: pointer; transition: border-color 140ms ease, transform 120ms ease; }
    .ap__fermer:active, .ap__seg button:active { transform: scale(0.97); }
    .ap__note { margin: 0; padding: 0 0.8rem 0.6rem; font-size: 0.74rem; color: var(--gv-muted); }
    .ap__cadre { flex: 1; min-height: 0; display: flex; justify-content: center; background: var(--gv-paper); border-top: 1px solid var(--gv-line); }
    .ap__cadre iframe { width: 100%; height: 100%; border: 0; background: #fff; transition: width 240ms cubic-bezier(0.77, 0, 0.175, 1); }
    .is-mobile .ap__cadre { padding: 0.8rem 0; }
    .is-mobile .ap__cadre iframe { width: min(390px, 100%); border: 1px solid var(--gv-line-strong); border-radius: 18px; }
    .ap__etat { align-self: center; color: var(--gv-muted); font-size: 0.85rem; }
    @media (max-width: 640px) {
      .ap { padding: 0; }
      .ap__fenetre { height: 100%; border: 0; }
      .ap__tete { padding-top: max(0.7rem, env(safe-area-inset-top, 0px)); }
    }
    @keyframes ap-fondu { from { opacity: 0; } }
    @keyframes ap-entree { from { opacity: 0; transform: scale(0.97); } }
    @media (prefers-reduced-motion: reduce) { .ap__fenetre { animation: ap-fondu 180ms ease-out; } .ap__cadre iframe { transition: none; } }
  `],
})
export class SiteApercuComponent implements OnChanges {
  @Input({ required: true }) item!: SiteItem;
  @Output() fermer = new EventEmitter<void>();

  private readonly api = inject(SiteApiService);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly theme = inject(ThemeService);

  readonly seule = signal(true);
  readonly appareil = signal<'ordi' | 'mobile'>(window.innerWidth < 700 ? 'mobile' : 'ordi');
  readonly html = signal<SafeHtml | null>(null);
  readonly erreur = signal('');

  ngOnChanges(): void {
    this.charger();
  }

  choisir(seule: boolean): void {
    if (seule === this.seule()) return;
    this.seule.set(seule);
    this.charger();
  }

  private charger(): void {
    this.html.set(null);
    this.erreur.set('');
    this.api.apercu(this.item.id, this.seule(), this.theme.isDarkMode() ? 'dark' : 'light').subscribe((r) => {
      // Le cadre est sans origine (sandbox sans allow-same-origin) : il ne voit ni l'app ni ses jetons.
      if (r) this.html.set(this.sanitizer.bypassSecurityTrustHtml(r.html));
      else this.erreur.set("L'aperçu n'a pas pu être préparé (site injoignable ?).");
    });
  }

  @HostListener('document:keydown.escape')
  echap(): void {
    this.fermer.emit();
  }
}
