import { Component, EventEmitter, HostListener, Input, Output, computed, signal } from '@angular/core';

/**
 * Visionneuse plein écran pour une série de photos (comme l'aperçu des pièces jointes des commandes) :
 * flèches, clavier (← → Échap), glisser du doigt, compteur. Fermée en cliquant hors de l'image.
 */
@Component({
  selector: 'gv-visionneuse',
  standalone: true,
  template: `
    <div class="vz" role="dialog" aria-modal="true" aria-label="Aperçu des photos" (click)="clicFond()"
      (touchstart)="debutToucher($event)" (touchend)="finToucher($event)">
      <button type="button" class="vz__btn vz__fermer" (click)="fermer.emit(); $event.stopPropagation()" aria-label="Fermer">✕</button>
      @if (images.length > 1) {
        <button type="button" class="vz__btn vz__nav vz__nav--prec" (click)="aller(-1); $event.stopPropagation()" aria-label="Photo précédente">‹</button>
        <button type="button" class="vz__btn vz__nav vz__nav--suiv" (click)="aller(1); $event.stopPropagation()" aria-label="Photo suivante">›</button>
        <div class="vz__compte" aria-live="polite">{{ position() + 1 }} / {{ images.length }}@if (position() === 0 && principale) { · photo principale }</div>
      }
      @if (courante(); as src) {
        <img class="vz__img" [src]="src" alt="" (click)="$event.stopPropagation()" draggable="false" />
      }
    </div>
  `,
  styles: [`
    .vz {
      position: fixed;
      inset: 0;
      z-index: 1500;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: calc(3.5rem + env(safe-area-inset-top, 0px)) 4.5rem calc(3rem + env(safe-area-inset-bottom, 0px));
      background: rgba(0, 0, 0, 0.88);
      cursor: zoom-out;
      touch-action: pan-y;
      animation: vz-fondu 160ms ease-out;
    }
    .vz__img {
      max-width: 100%;
      max-height: 100%;
      object-fit: contain;
      cursor: default;
      box-shadow: 0 20px 60px rgba(0, 0, 0, 0.5);
      animation: vz-entree 200ms cubic-bezier(0.23, 1, 0.32, 1);
    }
    .vz__btn {
      position: absolute;
      display: grid;
      place-items: center;
      border: 1px solid rgba(255, 255, 255, 0.25);
      background: rgba(20, 16, 13, 0.6);
      color: #f1ece3;
      cursor: pointer;
      font: inherit;
      transition: background-color 140ms ease, transform 120ms ease;
    }
    .vz__btn:active { transform: scale(0.96); }
    @media (hover: hover) and (pointer: fine) {
      .vz__btn:hover { background: rgba(20, 16, 13, 0.85); }
    }
    .vz__fermer {
      top: calc(0.8rem + env(safe-area-inset-top, 0px));
      right: 0.8rem;
      width: 40px;
      height: 40px;
      font-size: 1rem;
    }
    .vz__nav {
      top: 50%;
      width: 48px;
      height: 64px;
      margin-top: -32px;
      font-size: 2rem;
      line-height: 1;
    }
    .vz__nav--prec { left: 0.8rem; }
    .vz__nav--suiv { right: 0.8rem; }
    .vz__compte {
      position: absolute;
      bottom: calc(0.9rem + env(safe-area-inset-bottom, 0px));
      left: 50%;
      transform: translateX(-50%);
      color: #f1ece3;
      font-family: var(--font-mono, monospace);
      font-size: 0.78rem;
      letter-spacing: 0.08em;
      white-space: nowrap;
    }
    @media (max-width: 640px) {
      .vz { padding-left: 0.5rem; padding-right: 0.5rem; }
      .vz__nav { top: auto; bottom: calc(0.4rem + env(safe-area-inset-bottom, 0px)); margin-top: 0; width: 44px; height: 44px; font-size: 1.6rem; }
    }
    @keyframes vz-fondu { from { opacity: 0; } }
    @keyframes vz-entree { from { opacity: 0; transform: scale(0.96); } }
    @media (prefers-reduced-motion: reduce) {
      .vz__img { animation: vz-fondu 160ms ease-out; }
    }
  `],
})
export class VisionneuseComponent {
  /** Adresses des photos en grand. */
  @Input({ required: true }) images: string[] = [];
  @Input() set index(v: number) { this.position.set(v || 0); }
  /** Signale la première photo comme photo principale. */
  @Input() principale = false;
  @Output() fermer = new EventEmitter<void>();

  readonly position = signal(0);
  readonly courante = computed(() => this.images[this.position()] ?? null);
  private departX: number | null = null;
  /** Un glissement du doigt est suivi d'un clic : il ne doit pas fermer la visionneuse. */
  private ignorerClic = false;

  clicFond(): void {
    if (this.ignorerClic) { this.ignorerClic = false; return; }
    this.fermer.emit();
  }

  aller(sens: 1 | -1): void {
    const n = this.images.length;
    if (n > 1) this.position.set((this.position() + sens + n) % n);
  }

  @HostListener('document:keydown', ['$event'])
  clavier(e: KeyboardEvent): void {
    if (e.key === 'Escape') { e.stopPropagation(); this.fermer.emit(); }
    else if (e.key === 'ArrowLeft') this.aller(-1);
    else if (e.key === 'ArrowRight') this.aller(1);
  }

  debutToucher(e: TouchEvent): void {
    this.departX = e.touches[0]?.clientX ?? null;
  }

  finToucher(e: TouchEvent): void {
    if (this.departX === null) return;
    const dx = (e.changedTouches[0]?.clientX ?? this.departX) - this.departX;
    this.departX = null;
    if (Math.abs(dx) > 50) {
      this.ignorerClic = true;
      setTimeout(() => (this.ignorerClic = false), 400);
      this.aller(dx < 0 ? 1 : -1);
    }
  }
}
