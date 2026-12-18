import { ARCHETYPES, Intent, QUIRKS } from '../../ai';
import { BOSSES } from '../../content/bosses';
import { CONSUMABLES, ConsumableId, ConsumableUse } from '../../content/consumables';
import { ELITE_TRAITS } from '../../content/elites';
import {
  Card,
  CardId,
  HandResult,
  PASS_COUNT,
  PLAYER_SEAT,
  SEAT_COUNT,
  SUIT_NAMES,
  SUIT_SYMBOLS,
  SUITS,
  Suit,
  TakenCard,
  Trick,
  cardId,
  ScoreLine,
  cardLabel,
  currentHandPoints,
  explainHandScore,
  isQueenOfSpades,
  passTarget,
  passableCards,
} from '../../engine';
import {
  BALANCE,
  FEATS,
  QuirkReveal,
  RunState,
  SessionSnapshot,
  TableSession,
  TableSetup,
  buildTableSetup,
  finishTable,
  spendConsumable,
} from '../../run';
import { BOONS, BoonInstance, boonDescription, boonName } from '../../content/boons';
import { displayOrder, renderCard, renderCardBack } from '../cards';
import { classes, delay, h } from '../dom';
import { SPEED_TIMINGS, Speed } from '../settings';
import type { App } from '../app';
import { runHeader, toggleInfoPopover } from './common';

/** Pause before the hand result totals start counting, in milliseconds. */
const COUNT_UP_DELAY = 350;

const TABLE_SAVE_VERSION = 1;
/** How long a taken chip pulses when its count goes up. Matches .pulse in style.css. */
const TAKEN_PULSE_MS = 650;

/** A table in progress, as stored between page loads. */
interface TableSave {
  version: number;
  nodeId: string;
  seed: number;
  /** Who sits at the table, to catch a save from a different table. */
  seats: string[];
  session: SessionSnapshot;
  handResult: HandResult | null;
  autoFinishing: boolean;
  received: CardId[];
  log: string[];
}

const SEAT_POSITIONS = ['bottom', 'left', 'top', 'right'] as const;
const DIRECTION_LABEL = { left: 'left', right: 'right', across: 'across', hold: 'hold' } as const;

export class TableController {
  private readonly app: App;
  /** The run before this table, kept for saving consumable use. */
  private baseRun: RunState;
  /** The run including this table's new opponents. */
  private run: RunState;
  private readonly setup: TableSetup;
  private readonly session: TableSession;
  private selectedPass = new Set<CardId>();
  private hint = new Set<CardId>();
  private received = new Set<CardId>();
  private displayTrick: Trick | null = null;
  private lastPlay: { seat: number; id: CardId } | null = null;
  private busy = false;
  /** True while the cards you were passed are lifted for you to see. */
  private passReview = false;
  private endPassReview: (() => void) | null = null;
  private autoFinishing = false;
  private handResult: HandResult | null = null;
  /** When the current hand result was first shown, so the count-up survives re-renders. */
  private resultShownAt: number | null = null;
  /** Offer option waiting for you to say which held boon it replaces. */
  private replacing: number | null = null;
  /** Whose points the hand result breaks down. Tap a row to switch. */
  private breakdownSeat = PLAYER_SEAT;
  private log: string[] = [];
  /** When the "Hearts are broken" banner disappears (performance.now() time), or 0. */
  private bannerUntil = 0;
  /** Taken counts last drawn per seat, so a chip pulses when its number goes up. */
  private shownCounts: ({ hearts: number; queen: boolean } | null)[] = [null, null, null, null];
  /** When each seat's hearts and queen chips started pulsing (performance.now() time), or 0. */
  private heartsPulseAt = [0, 0, 0, 0];
  private queenPulseAt = [0, 0, 0, 0];

  constructor(app: App, run: RunState, nodeId: string) {
    this.app = app;
    this.baseRun = run;
    const built = buildTableSetup(run, nodeId);
    this.run = built.run;
    this.setup = built.setup;
    this.session = new TableSession(built.setup, run.relics);
    if (!this.restore()) {
      this.introLog();
      this.persist();
    }
  }

  // -------------------------------------------------------------------------
  // Saving
  // -------------------------------------------------------------------------

  private seatIds(): string[] {
    return this.setup.seats.map((seat) => seat.profile.id);
  }

  /** Saves the table as it stands, so a reload picks up at the same card. */
  private persist(): void {
    const save: TableSave = {
      version: TABLE_SAVE_VERSION,
      nodeId: this.setup.nodeId,
      seed: this.setup.config.seed,
      seats: this.seatIds(),
      session: this.session.snapshot(),
      handResult: this.handResult,
      autoFinishing: this.autoFinishing,
      received: [...this.received],
      log: this.log,
    };
    this.app.saveTable(save);
  }

  /** Picks up a saved table if it belongs to this one. Returns false to start fresh. */
  private restore(): boolean {
    const saved = this.app.savedTable() as Partial<TableSave> | null;
    if (saved === null || typeof saved !== 'object') {
      return false;
    }
    const sameTable = saved.version === TABLE_SAVE_VERSION
      && saved.nodeId === this.setup.nodeId
      && saved.seed === this.setup.config.seed
      && Array.isArray(saved.seats)
      && saved.seats.join('|') === this.seatIds().join('|');
    if (!sameTable || saved.session === undefined) {
      return false;
    }
    const fresh = this.session.snapshot();
    try {
      this.session.restore(saved.session);
      // Touch the restored state the way a render would, so a broken save fails here.
      this.session.playerLegal();
      this.session.isSettled();
    } catch {
      this.session.restore(fresh);
      return false;
    }
    this.handResult = saved.handResult ?? null;
    this.autoFinishing = saved.autoFinishing === true;
    this.received = new Set(saved.received ?? []);
    this.log = Array.isArray(saved.log) ? saved.log : [];
    return true;
  }

  private get timing() {
    return SPEED_TIMINGS[this.app.settings.speed];
  }

  private name(seat: number): string {
    if (seat === PLAYER_SEAT) {
      return 'You';
    }
    return this.setup.seats[seat - 1].profile.name;
  }

  private addLog(message: string): void {
    this.log = [message, ...this.log].slice(0, 8);
  }

  private introLog(): void {
    if (this.setup.kind === 'boss' && this.setup.bossRule !== null) {
      this.addLog(`${BOSSES[this.run.map.boss].name} sits down. ${this.setup.bossRule}`);
    }
    for (const seat of this.setup.seats) {
      if (seat.isRival) {
        this.addLog(`${seat.profile.name} is back for another round.`);
      }
      if (seat.eliteTrait !== null) {
        const trait = ELITE_TRAITS[seat.eliteTrait];
        this.addLog(`${seat.profile.name} is an elite: ${trait.name}. ${trait.description}`);
      }
    }
    this.addLog(`First to ${this.session.target} ends the table.`);
  }

  private logReveal(reveal: QuirkReveal | null): void {
    if (reveal === null) {
      return;
    }
    const quirk = QUIRKS[reveal.quirk];
    this.addLog(`💡 ${this.name(reveal.seat)} shows a habit: ${quirk.name}. ${quirk.description}`);
  }

  // -------------------------------------------------------------------------
  // Flow
  // -------------------------------------------------------------------------

  afterRender(): void {
    if (this.busy || this.handResult !== null || this.passReview) {
      return;
    }
    const hand = this.session.hand;
    if (hand.phase === 'complete') {
      void this.advance();
      return;
    }
    if (hand.phase === 'playing' && (!this.session.isPlayerTurn() || this.autoFinishing)) {
      void this.advance();
    }
  }

  private async step(card: Card | null): Promise<void> {
    const wasBroken = this.session.hand.heartsBroken;
    const { event, reveal } = this.session.step(card);
    this.lastPlay = { seat: event.seat, id: cardId(event.card) };
    this.logReveal(reveal);
    if (event.trickComplete) {
      this.received.clear();
    }
    this.persist();
    if (!wasBroken && this.session.hand.heartsBroken) {
      this.announceHeartsBroken(event.seat, event.card);
    }
    if (event.trickComplete) {
      const tricks = this.session.hand.completedTricks;
      const trick = tricks[tricks.length - 1];
      this.displayTrick = trick;
      this.received.clear();
      this.app.render();
      if (this.autoFinishing) {
        await delay(Math.min(120, this.timing.trick));
        await this.collectTrick(trick.winner, Math.min(150, this.timing.collect));
      } else {
        await delay(this.timing.trick);
        await this.waitForBanner();
        await this.collectTrick(trick.winner, this.timing.collect);
      }
      this.displayTrick = null;
      this.lastPlay = null;
    }
    this.app.render();
  }

  /**
   * Makes sure the player notices the first heart of the hand: a log line and
   * a banner over the table. Play carries on underneath, but a finished trick
   * stays on the table until the banner is gone (see waitForBanner).
   */
  private announceHeartsBroken(seat: number, card: Card): void {
    const who = seat === PLAYER_SEAT ? 'You broke hearts' : `${this.name(seat)} broke hearts`;
    this.addLog(`💔 Hearts are broken! ${who} with the ${cardLabel(card)}.`);
    const duration = this.autoFinishing ? 0 : this.timing.heartsBroken;
    if (duration <= 0) {
      return;
    }
    this.bannerUntil = performance.now() + duration;
    this.showHeartsBrokenBanner(`${who} with the ${cardLabel(card)}`, duration);
  }

  /**
   * The banner covers the trick, so a finished trick is not collected while it
   * shows. Once it is gone, the cards stay a moment longer so you can see them.
   */
  private async waitForBanner(): Promise<void> {
    const remaining = this.bannerUntil - performance.now();
    if (remaining <= 0) {
      return;
    }
    await delay(remaining + Math.max(500, this.timing.trick));
  }

  /**
   * The banner lives outside the re-rendered screen, so it is not rebuilt
   * (and its animation restarted) every time the table renders.
   */
  private showHeartsBrokenBanner(who: string, duration: number): void {
    for (const old of document.querySelectorAll('.hearts-broken-banner')) {
      old.remove();
    }
    const banner = h('div', { class: 'hearts-broken-banner', role: 'status', style: `--banner-ms:${duration}ms` },
      h('div', { class: 'hearts-broken-icon' }, '💔'),
      h('div', { class: 'hearts-broken-text' },
        h('strong', {}, 'Hearts are broken'),
        h('span', {}, who),
      ),
    );
    const area = this.app.root.querySelector<HTMLElement>('.trick-area');
    if (area !== null) {
      const box = area.getBoundingClientRect();
      banner.style.left = `${box.left + box.width / 2}px`;
      banner.style.top = `${box.top + box.height / 2}px`;
    }
    document.body.append(banner);
    window.setTimeout(() => {
      banner.remove();
    }, duration + 400);
  }

  /** Slides the cards of the finished trick over to the seat that took it. */
  private async collectTrick(winner: number | null, duration: number): Promise<void> {
    if (winner === null || duration <= 0) {
      return;
    }
    const target = this.app.root.querySelector<HTMLElement>(this.seatSelector(winner));
    const cards = this.app.root.querySelectorAll<HTMLElement>('.trick-area .card');
    if (target === null || cards.length === 0) {
      return;
    }
    const goal = target.getBoundingClientRect();
    const goalX = goal.left + goal.width / 2;
    const goalY = goal.top + goal.height / 2;
    for (const card of cards) {
      const box = card.getBoundingClientRect();
      const dx = goalX - (box.left + box.width / 2);
      const dy = goalY - (box.top + box.height / 2);
      card.style.transition = `transform ${duration}ms ease-in, opacity ${duration}ms ease-in`;
      card.style.transform = `translate(${dx}px, ${dy}px) scale(0.45)`;
      card.style.opacity = '0';
    }
    await delay(duration);
  }

  private seatSelector(seat: number): string {
    if (seat === PLAYER_SEAT) {
      return '.seat.player .hand';
    }
    return `.seat.seat-${SEAT_POSITIONS[seat]}`;
  }

  private async advance(): Promise<void> {
    if (this.busy) {
      return;
    }
    this.busy = true;
    try {
      for (let guard = 0; guard < 200; guard++) {
        const hand = this.session.hand;
        if (hand.phase === 'complete') {
          this.handResult = this.session.finishHand();
          this.autoFinishing = false;
          this.describeResult(this.handResult);
          this.persist();
          break;
        }
        if (hand.phase !== 'playing') {
          break;
        }
        // Your cards are only ever played by you, unless you chose Finish hand.
        if (this.session.isPlayerTurn() && !this.autoFinishing) {
          break;
        }
        await delay(this.autoFinishing ? 40 : this.timing.play);
        await this.step(null);
      }
    } finally {
      this.busy = false;
      this.app.render();
    }
  }

  private describeResult(result: HandResult): void {
    if (result.moonShooter !== null) {
      this.addLog(`🌕 ${this.name(result.moonShooter)} shot the moon!`);
    }
    for (const feat of this.session.lastFeats) {
      this.addLog(`${FEATS[feat].icon} Feat: ${FEATS[feat].name}. ${FEATS[feat].reward}`);
    }
    const lost = this.session.lostBoon;
    if (lost !== null) {
      this.addLog(`💔 Worst hand at the table: you lost ${BOONS[lost.id].icon} ${boonName(lost)}.`);
    }
  }

  private async playCard(card: Card): Promise<void> {
    if (this.busy || !this.session.isPlayerTurn()) {
      return;
    }
    this.hint.clear();
    this.busy = true;
    try {
      await this.step(card);
    } finally {
      this.busy = false;
    }
    await this.advance();
  }

  /** Plays out a settled hand quickly, only when you ask for it. */
  private finishHandForMe(): void {
    if (this.busy || !this.session.isSettled()) {
      return;
    }
    this.autoFinishing = true;
    this.addLog('You let the rest of the hand play out.');
    this.persist();
    void this.advance();
  }

  private togglePass(card: Card): void {
    const id = cardId(card);
    if (this.selectedPass.has(id)) {
      this.selectedPass.delete(id);
    } else if (this.selectedPass.size < PASS_COUNT) {
      this.selectedPass.add(id);
    }
    this.app.render();
  }

  private submitPass(): void {
    const hand = this.session.hand.hands[PLAYER_SEAT];
    const cards = hand.filter((c) => this.selectedPass.has(cardId(c)));
    if (cards.length !== PASS_COUNT) {
      return;
    }
    const direction = this.session.hand.passDirection;
    const reveals = this.session.passCards(cards);
    this.selectedPass.clear();
    this.hint.clear();
    this.received = new Set(this.session.hand.received[PLAYER_SEAT].map(cardId));
    const from = this.session.hand.received[PLAYER_SEAT].map(cardLabel).join(' ');
    this.addLog(`You passed ${direction} and received ${from}.`);
    for (const reveal of reveals) {
      this.logReveal(reveal);
    }
    this.persist();
    void this.reviewPass();
  }

  /**
   * Holds play for a moment with the received cards lifted out of the hand,
   * so you can see what you were passed. Continue (or the timer) ends it.
   */
  private async reviewPass(): Promise<void> {
    this.passReview = true;
    this.app.render();
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        this.endPassReview = null;
        resolve();
      }, this.timing.passReview);
      this.endPassReview = () => {
        clearTimeout(timer);
        this.endPassReview = null;
        resolve();
      };
    });
    this.passReview = false;
    this.app.render();
  }

  private passSourceName(): string {
    const direction = this.session.hand.passDirection;
    for (let seat = 1; seat < SEAT_COUNT; seat++) {
      if (passTarget(seat, direction) === PLAYER_SEAT) {
        return this.name(seat);
      }
    }
    return '';
  }

  private showHint(): void {
    if (this.session.hand.phase === 'passing') {
      this.hint = new Set(this.session.suggestedPass().map(cardId));
    }
    this.app.render();
  }

  private nextHand(): void {
    if (this.session.offer !== null) {
      return;
    }
    this.replacing = null;
    this.handResult = null;
    this.resultShownAt = null;
    this.breakdownSeat = PLAYER_SEAT;
    this.session.nextHand();
    this.received.clear();
    this.lastPlay = null;
    const direction = this.session.hand.passDirection;
    if (direction === 'hold') {
      this.addLog(`Hand ${this.session.hand.handNumber + 1}: no passing.`);
    } else {
      this.addLog(`Hand ${this.session.hand.handNumber + 1}: pass ${direction}.`);
    }
    this.persist();
    this.app.render();
  }

  private leaveTable(): void {
    const result = finishTable(this.run, this.setup, { table: this.session.table, revealed: this.session.revealed });
    this.app.table = null;
    this.app.saveTable(null);
    this.app.setRun(result);
  }

  // -------------------------------------------------------------------------
  // Consumables
  // -------------------------------------------------------------------------

  private canUseConsumable(): boolean {
    return !this.busy && this.session.isPlayerTurn() && !this.autoFinishing && this.handResult === null;
  }

  private useConsumable(index: number, use: ConsumableUse): void {
    const message = this.session.useConsumable(use);
    this.addLog(`${CONSUMABLES[use.id].icon} ${message}`);
    this.run = spendConsumable(this.run, index);
    this.baseRun = spendConsumable(this.baseRun, index);
    this.app.closeModal();
    this.persist();
    this.app.setRun(this.baseRun);
  }

  private openConsumable(index: number, id: ConsumableId): void {
    const def = CONSUMABLES[id];
    const opponents = [1, 2, 3];
    const suitButtons = (onPick: (suit: Suit) => void) =>
      h('div', { class: 'choice-row' }, SUITS.map((suit) =>
        h('button', { class: `suit-button suit-${suit}`, onclick: () => onPick(suit) }, `${SUIT_SYMBOLS[suit]} ${SUIT_NAMES[suit]}`)));
    const opponentButtons = (onPick: (seat: number) => void) =>
      h('div', { class: 'choice-row' }, opponents.map((seat) =>
        h('button', { onclick: () => onPick(seat) }, `${this.setup.seats[seat - 1].profile.portrait} ${this.name(seat)}`)));
    let body: HTMLElement;
    switch (def.target) {
      case 'suit': {
        body = suitButtons((suit) => {
          if (id === 'void') {
            this.useConsumable(index, { id: 'void', seat: PLAYER_SEAT, suit });
          } else {
            this.useConsumable(index, { id: 'command', seat: PLAYER_SEAT, suit });
          }
        });
        break;
      }
      case 'opponent': {
        body = opponentButtons((seat) => this.useConsumable(index, { id: 'peek', seat: PLAYER_SEAT, opponent: seat }));
        break;
      }
      case 'opponentAndCard': {
        let chosenSeat: number | null = null;
        const cardsRow = h('div', { class: 'choice-cards' });
        const status = h('p', { class: 'muted' }, 'First choose who to switch with.');
        const renderCards = () => {
          cardsRow.replaceChildren(...this.session.hand.hands[PLAYER_SEAT].map((card) =>
            renderCard(card, {
              size: 'small',
              disabled: chosenSeat === null,
              enchantment: this.run.enchantments[cardId(card)],
              onClick: () => {
                if (chosenSeat !== null) {
                  this.useConsumable(index, { id: 'switch', seat: PLAYER_SEAT, opponent: chosenSeat, card });
                }
              },
            })));
        };
        renderCards();
        body = h('div', {},
          opponentButtons((seat) => {
            chosenSeat = seat;
            status.textContent = `Now choose the card to give ${this.name(seat)}.`;
            renderCards();
          }),
          status,
          cardsRow,
        );
        break;
      }
    }
    this.app.showModal(
      h('div', { class: 'consumable-modal' },
        h('h2', {}, `${def.icon} ${def.name}`),
        h('p', {}, def.description),
        body,
        h('div', { class: 'actions' }, h('button', { class: 'ghost', onclick: () => this.app.closeModal() }, 'Cancel')),
      ),
    );
  }

  // -------------------------------------------------------------------------
  // Rendering
  // -------------------------------------------------------------------------

  private intentFor(seat: number): Intent | null {
    return this.session.intents[seat] ?? null;
  }

  private moonAbandoned(seat: number): boolean {
    const hand = this.session.hand;
    for (let s = 0; s < SEAT_COUNT; s++) {
      if (s === seat) {
        continue;
      }
      if (hand.taken[s].some((t) => t.card.suit === 'H' || isQueenOfSpades(t.card))) {
        return true;
      }
    }
    return false;
  }

  private renderIntent(seat: number): HTMLElement | null {
    const intent = this.intentFor(seat);
    if (intent === null || this.session.hand.phase === 'passing') {
      return h('span', { class: 'intent muted', title: 'Intent shows once the cards are passed.' }, '… deciding');
    }
    switch (intent.kind) {
      case 'safe': {
        return h('span', { class: 'intent safe', title: 'Trying to take as few points as possible.' }, '🛡 Playing safe');
      }
      case 'moon': {
        const abandoned = this.moonAbandoned(seat);
        return h('span', { class: classes('intent', 'moon', abandoned && 'abandoned'), title: abandoned ? 'Someone else has taken points, so the moon is off.' : 'Trying to take every heart and the Queen.' }, abandoned ? '🌑 Moon (failed)' : '🌕 Going for the moon');
      }
      case 'hunt': {
        const target = intent.target ?? 0;
        return h('span', { class: 'intent hunt', title: 'Will dump points on this seat when it can.' }, `🎯 Hunting ${target === PLAYER_SEAT ? 'you' : this.name(target)}`);
      }
    }
  }

  private scoreBar(seat: number): HTMLElement {
    const score = this.session.table.scores[seat];
    let handPts = 0;
    if (this.session.hand.phase !== 'complete') {
      const hand = this.session.hand;
      const taken = hand.taken.map((_, s) => this.shownTaken(s));
      handPts = currentHandPoints({ ...hand, taken }, seat, this.session.rules);
    }
    const target = this.session.target;
    const pct = Math.max(0, Math.min(100, (score / target) * 100));
    const handPct = Math.max(0, Math.min(100 - pct, (Math.max(0, handPts) / target) * 100));
    return h('div', { class: 'score' },
      h('div', { class: 'score-track' },
        h('div', { class: 'score-fill', style: `width:${pct}%` }),
        h('div', { class: 'score-hand', style: `left:${pct}%;width:${handPct}%` }),
      ),
      h('span', { class: 'score-text' }, `${score}`, handPts !== 0 ? h('span', { class: 'score-delta' }, ` ${handPts > 0 ? '+' : ''}${handPts}`) : null, h('span', { class: 'muted' }, ` / ${target}`)),
    );
  }

  /**
   * What a seat has taken, as far as the table shows it: a finished trick only
   * counts once its cards have slid over to the seat that won it.
   */
  private shownTaken(seat: number): TakenCard[] {
    const taken = this.session.hand.taken[seat];
    const trick = this.displayTrick;
    if (trick === null || trick.winner !== seat) {
      return taken;
    }
    const onTable = new Set(trick.plays.map((p) => cardId(p.card)));
    return taken.filter((t) => !onTable.has(cardId(t.card)));
  }

  /**
   * Inline style that keeps a chip's pulse going across re-renders, or
   * undefined once it is over. A negative delay resumes the animation where it was.
   */
  private pulseStyle(startedAt: number): string | undefined {
    const elapsed = performance.now() - startedAt;
    if (startedAt === 0 || elapsed >= TAKEN_PULSE_MS) {
      return undefined;
    }
    return `animation-delay:-${Math.round(elapsed)}ms`;
  }

  /** Starts a chip's pulse when its count has gone up since it was last drawn. */
  private notePulses(seat: number, hearts: number, queen: boolean): void {
    const before = this.shownCounts[seat];
    const now = performance.now();
    if (before !== null && hearts > before.hearts) {
      this.heartsPulseAt[seat] = now;
    }
    if (before !== null && queen && !before.queen) {
      this.queenPulseAt[seat] = now;
    }
    if (hearts === 0) {
      this.heartsPulseAt[seat] = 0;
    }
    if (!queen) {
      this.queenPulseAt[seat] = 0;
    }
    this.shownCounts[seat] = { hearts, queen };
  }

  /** What a seat has taken this hand: a heart counter and, if they have it, the Queen of Spades. */
  private renderTaken(seat: number): HTMLElement {
    const taken = this.shownTaken(seat);
    let hearts = 0;
    let hasQueen = false;
    for (const t of taken) {
      if (t.card.suit === 'H') {
        hearts++;
      }
      if (isQueenOfSpades(t.card)) {
        hasQueen = true;
      }
    }
    this.notePulses(seat, hearts, hasQueen);
    const heartsPulse = this.pulseStyle(this.heartsPulseAt[seat]);
    const queenPulse = this.pulseStyle(this.queenPulseAt[seat]);
    const who = seat === PLAYER_SEAT ? 'You have' : `${this.name(seat)} has`;
    return h('div', { class: 'taken' },
      h('span', {
        class: classes('taken-hearts', hearts === 0 && 'none', heartsPulse !== undefined && 'pulse'),
        style: heartsPulse,
        title: `${who} taken ${hearts} heart${hearts === 1 ? '' : 's'} this hand.`,
      }, h('span', { class: 'taken-suit' }, '♥'), h('span', { class: 'taken-count' }, `${hearts}`)),
      hasQueen
        ? h('span', { class: classes('taken-queen', queenPulse !== undefined && 'pulse'), style: queenPulse, title: `${who} taken the Queen of Spades this hand.` }, 'Q♠')
        : null,
    );
  }

  private renderOpponent(seat: number): HTMLElement {
    const info = this.setup.seats[seat - 1];
    const profile = info.profile;
    const personality = this.setup.personalities[seat];
    const archetype = ARCHETYPES[personality.archetype];
    const hand = this.session.hand;
    const visible = this.session.visibleCards(seat);
    const visibleIds = new Set(visible.map(cardId));
    const hiddenCount = hand.hands[seat].length - visible.length;
    const isTurn = hand.phase === 'playing' && hand.turn === seat && this.displayTrick === null && !this.passReview;
    const tookTrick = this.displayTrick !== null && this.displayTrick.winner === seat;
    const peeking = this.session.peekSeat === seat;
    return h('div', { class: classes('seat', 'opponent', `seat-${SEAT_POSITIONS[seat]}`, isTurn && 'active', tookTrick && 'took', profile.isBoss && 'boss', info.eliteTrait !== null && 'elite') },
      h('div', { class: 'seat-head' },
        h('div', { class: 'portrait' }, profile.portrait),
        h('div', { class: 'seat-id' },
          h('div', { class: 'seat-name' }, profile.name),
          h('div', { class: 'seat-tags' },
            h('span', { class: 'tag archetype', title: archetype.description }, profile.isBoss ? 'Boss' : archetype.name),
            info.isRival ? h('span', { class: 'tag rival', title: `You have met ${profile.name} ${profile.timesMet} time${profile.timesMet === 1 ? '' : 's'} before.` }, `Rival ×${profile.timesMet}`) : null,
            info.eliteTrait !== null ? h('span', { class: 'tag elite', title: ELITE_TRAITS[info.eliteTrait].description }, `💀 ${ELITE_TRAITS[info.eliteTrait].name}`) : null,
          ),
        ),
      ),
      this.scoreBar(seat),
      this.renderTaken(seat),
      this.renderIntent(seat),
      h('div', { class: 'quirks' },
        personality.quirks.map((q) => {
          if (this.session.isRevealed(seat, q)) {
            return h('span', { class: 'quirk known', title: QUIRKS[q].description }, QUIRKS[q].name);
          }
          return h('span', { class: 'quirk hidden', title: 'A habit you have not seen yet.' }, '???');
        }),
      ),
      h('div', { class: 'seat-cards' },
        visible.map((c) => renderCard(c, { size: 'tiny', enchantment: this.run.enchantments[cardId(c)], extraClass: peeking || this.session.faceUp ? '' : 'known' })),
        hiddenCount > 0 ? h('div', { class: 'backs' }, Array.from({ length: hiddenCount }, () => renderCardBack('tiny'))) : null,
        visibleIds.size === 0 && hiddenCount === 0 ? h('span', { class: 'muted small-text' }, 'No cards') : null,
      ),
    );
  }

  private renderTrick(): HTMLElement {
    const hand = this.session.hand;
    const trick = this.displayTrick ?? hand.currentTrick;
    const winner = this.displayTrick?.winner ?? null;
    const slots = SEAT_POSITIONS.map((pos, seat) => {
      const play = trick.plays.find((p) => p.seat === seat);
      if (play === undefined) {
        return h('div', { class: `trick-slot slot-${pos}` });
      }
      const isNew = this.lastPlay !== null && this.lastPlay.seat === seat && this.lastPlay.id === cardId(play.card) && this.displayTrick === null;
      return h('div', { class: `trick-slot slot-${pos}` },
        renderCard(play.card, {
          enchantment: this.run.enchantments[cardId(play.card)],
          extraClass: classes(isNew && `fly-${pos}`, winner === seat && 'trick-winner', winner !== null && winner !== seat && 'trick-loser'),
        }));
    });
    const status: string[] = [];
    if (hand.phase === 'playing') {
      status.push(hand.heartsBroken ? '♥ broken' : '♥ not broken');
      if (hand.forcedLeadSuit !== null) {
        status.push(`👑 next lead: ${SUIT_SYMBOLS[hand.forcedLeadSuit]}`);
      }
    }
    let caption = '';
    if (winner !== null) {
      caption = `${this.name(winner)} take${winner === PLAYER_SEAT ? '' : 's'} the trick`;
    } else if (hand.phase === 'passing') {
      caption = hand.passDirection === 'hold' ? '' : `Choose ${PASS_COUNT} cards to pass ${DIRECTION_LABEL[hand.passDirection]}`;
    } else if (this.passReview) {
      caption = `${this.passSourceName()} passed you these`;
    } else if (this.session.isPlayerTurn() && !this.busy) {
      caption = 'Your turn';
    }
    return h('div', { class: 'trick-wrap' },
      h('div', { class: 'trick-area' }, slots),
      h('div', { class: 'trick-center' },
        h('div', { class: 'trick-caption' }, caption),
        h('div', { class: 'trick-status' }, status.join(' · ')),
      ),
    );
  }

  private renderPlayer(): HTMLElement {
    const hand = this.session.hand;
    const myCards = displayOrder(hand.hands[PLAYER_SEAT]);
    const passing = hand.phase === 'passing';
    const legal = new Set(this.session.playerLegal().map(cardId));
    const myTurn = this.session.isPlayerTurn() && !this.busy && this.handResult === null && !this.autoFinishing && !this.passReview;
    const passable = new Set(passableCards(hand, PLAYER_SEAT, this.session.rules).map(cardId));
    const tookTrick = this.displayTrick !== null && this.displayTrick.winner === PLAYER_SEAT;

    // Cards sit in slots that shrink to fit the screen; each card overflows its
    // slot so the hand overlaps like a real fan. On your turn, when only some
    // cards can be played (following suit, say), the others are squeezed
    // together so the cards you can play get the room.
    const count = myCards.length;
    const squeeze = myTurn && !passing && legal.size > 0 && legal.size < count;
    const slots = myCards.map((card, index) => {
      const offset = index - (count - 1) / 2;
      const style = `--rot:${(offset * 0.9).toFixed(2)}deg;--arc:${(offset * offset * 0.3).toFixed(1)}px`;
      const squeezed = squeeze && !legal.has(cardId(card));
      return h('div', { class: classes('hand-slot', squeezed && 'squeezed'), style }, this.renderHandCard(card, passing, passable, legal, myTurn));
    });

    return h('div', { class: classes('seat', 'player', myTurn && 'active', tookTrick && 'took') },
      h('div', { class: 'player-bar' },
        h('div', { class: 'player-id' }, h('strong', {}, 'You'), this.scoreBar(PLAYER_SEAT), this.renderTaken(PLAYER_SEAT), this.renderBoonChips()),
        this.renderPlayerActions(passing),
      ),
      h('div', { class: classes('hand', passing && 'passing') }, slots),
    );
  }

  private renderHandCard(
    card: Card,
    passing: boolean,
    passable: ReadonlySet<CardId>,
    legal: ReadonlySet<CardId>,
    myTurn: boolean,
  ): HTMLElement {
    const id = cardId(card);
    if (passing) {
      const canPass = passable.has(id);
      return renderCard(card, {
        selected: this.selectedPass.has(id),
        highlight: this.hint.has(id),
        disabled: !canPass,
        enchantment: this.run.enchantments[id],
        title: canPass ? undefined : 'This card cannot be passed.',
        onClick: canPass ? () => this.togglePass(card) : undefined,
      });
    }
    const playable = myTurn && legal.has(id);
    const lifted = this.passReview && this.received.has(id);
    return renderCard(card, {
      playable,
      disabled: myTurn && !playable,
      highlight: this.received.has(id),
      extraClass: lifted ? 'raised' : undefined,
      enchantment: this.run.enchantments[id],
      title: this.received.has(id) ? 'Passed to you this hand' : undefined,
      onClick: playable ? () => void this.playCard(card) : undefined,
    });
  }

  private renderPlayerActions(passing: boolean): HTMLElement {
    const hand = this.session.hand;
    if (passing) {
      const target = passTarget(PLAYER_SEAT, hand.passDirection);
      return h('div', { class: 'player-actions' },
        h('button', { class: 'ghost small', onclick: () => this.showHint(), title: 'Highlight the cards the AI would pass' }, 'Hint'),
        h('button', { class: 'primary', disabled: this.selectedPass.size !== PASS_COUNT, onclick: () => this.submitPass() },
          `Pass ${this.selectedPass.size}/${PASS_COUNT} ${DIRECTION_LABEL[hand.passDirection]} to ${this.name(target)}`),
      );
    }
    if (this.passReview) {
      return h('div', { class: 'player-actions' },
        h('button', {
          class: 'primary continue',
          onclick: () => {
            if (this.endPassReview !== null) {
              this.endPassReview();
            }
          },
        }, 'Continue'),
      );
    }
    const usable = this.canUseConsumable();
    // Once no card left can score, you may hand the rest of the hand to the AI.
    const offerFinish = usable && this.session.isSettled();
    return h('div', { class: 'player-actions' },
      offerFinish
        ? h('button', {
          class: 'ghost small finish-hand',
          title: 'No points are left in play. Let the rest of this hand play out quickly.',
          onclick: () => this.finishHandForMe(),
        }, 'Finish hand ⏭')
        : null,
      this.run.consumables.map((id, index) => {
        const def = CONSUMABLES[id];
        return h('button', {
          class: 'consumable-button',
          disabled: !usable,
          title: `${def.name}: ${def.description}${usable ? '' : ' (Use on your turn.)'}`,
          onclick: () => this.openConsumable(index, id),
        }, `${def.icon} ${def.name}`);
      }),
    );
  }

  /** Milliseconds per counted point, or 0 when the totals should just appear. */
  private countUpTick(): number {
    if (this.app.settings.speed === 'instant') {
      return 0;
    }
    if (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return 0;
    }
    return this.app.settings.speed === 'fast' ? 25 : 55;
  }

  /**
   * Ticks the totals from the pre-hand scores to the new ones, one point at a
   * time. The rows are kept in standings order while they count, so when one
   * seat passes another their rows slide past each other.
   */
  private animateTotals(rows: ResultRow[], result: HandResult, list: HTMLElement): void {
    const totals = this.session.table.scores;
    const before = totals.map((total, seat) => total - result.points[seat]);
    // On the first hand everyone starts tied on 0, so there is no movement to show.
    const showMovement = before.some((total) => total !== 0);
    const tick = this.countUpTick();
    if (this.resultShownAt === null) {
      this.resultShownAt = performance.now();
    }
    const startedAt = this.resultShownAt + COUNT_UP_DELAY;
    const update = (now: number): boolean => {
      const steps = tick === 0 ? Infinity : Math.max(0, Math.floor((now - startedAt) / tick));
      const shown: number[] = [];
      let done = true;
      for (const row of rows) {
        const points = result.points[row.seat];
        const counted = Math.min(Math.abs(points), steps);
        const counting = counted < Math.abs(points);
        if (counting) {
          done = false;
        }
        shown[row.seat] = before[row.seat] + Math.sign(points) * counted;
        row.total.textContent = String(shown[row.seat]);
        row.total.classList.toggle('counting', counting && steps > 0);
      }
      const order = standingsOrder(shown, totals, before);
      for (const row of rows) {
        const slot = order.indexOf(row.seat);
        const previous = row.el.dataset.slot;
        if (previous !== undefined && Number(previous) !== slot) {
          this.flashMove(row.el, slot < Number(previous) ? 'rising' : 'falling');
        }
        row.el.dataset.slot = String(slot);
        row.el.style.setProperty('--slot', String(slot));
        const place = placeOf(shown, row.seat);
        row.place.replaceChildren(ordinal(place));
        if (done && showMovement) {
          const placeBefore = placeOf(before, row.seat);
          if (place < placeBefore) {
            row.place.append(h('span', { class: 'move up', title: `Up from ${ordinal(placeBefore)}` }, '▲'));
          } else if (place > placeBefore) {
            row.place.append(h('span', { class: 'move down', title: `Down from ${ordinal(placeBefore)}` }, '▼'));
          }
        }
      }
      return done;
    };
    // The first placement happens without a transition, so a re-render in the
    // middle of the count does not make the rows jump.
    const finished = update(performance.now());
    requestAnimationFrame(() => {
      list.classList.add('animated');
    });
    if (finished) {
      return;
    }
    const frame = (now: number): void => {
      // A re-render replaces the rows; the new render starts its own loop.
      if (!list.isConnected) {
        return;
      }
      if (!update(now)) {
        requestAnimationFrame(frame);
      }
    };
    requestAnimationFrame(frame);
  }

  /** Briefly marks a row that just changed place. */
  private flashMove(row: HTMLElement, direction: 'rising' | 'falling'): void {
    row.classList.remove('rising', 'falling');
    // Restart the highlight if the row moves again before it has faded.
    void row.offsetWidth;
    row.classList.add(direction);
    window.setTimeout(() => {
      row.classList.remove(direction);
    }, 700);
  }

  private renderHandResult(result: HandResult): HTMLElement {
    const finished = this.session.finished;
    const rows: ResultRow[] = [0, 1, 2, 3].map((seat) => {
      const place = h('span', { class: 'result-place' });
      const total = h('span', { class: 'result-total' });
      const points = result.points[seat];
      const el = h('div', {
        class: classes('result-row', seat === PLAYER_SEAT && 'you', seat === this.breakdownSeat && 'selected'),
        role: 'button',
        tabindex: '0',
        'aria-label': `Show how ${seat === PLAYER_SEAT ? 'you' : this.name(seat)} scored this hand`,
      },
        place,
        h('span', { class: 'result-name' }, this.name(seat)),
        h('span', { class: 'result-hand' }, `${points > 0 ? '+' : ''}${points}`),
        total,
      );
      return { seat, el, place, total };
    });
    const list = h('div', { class: 'result-rows' }, rows.map((row) => row.el));
    this.animateTotals(rows, result, list);
    const breakdown = h('div', { class: 'result-breakdown' });
    const showBreakdown = (seat: number): void => {
      this.breakdownSeat = seat;
      for (const row of rows) {
        row.el.classList.toggle('selected', row.seat === seat);
      }
      breakdown.replaceChildren(...this.renderBreakdown(seat, result.points[seat]));
    };
    for (const row of rows) {
      row.el.addEventListener('click', () => {
        showBreakdown(row.seat);
      });
      row.el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          showBreakdown(row.seat);
        }
      });
    }
    showBreakdown(this.breakdownSeat);
    let headline = `Hand ${result.handNumber + 1} done`;
    if (result.moonShooter !== null) {
      headline = `🌕 ${this.name(result.moonShooter)} shot the moon!`;
    }
    if (finished) {
      const loser = this.session.table.scores.findIndex((s) => s >= this.session.target);
      headline = `${this.name(loser)} reached ${this.session.target}. The table is over.`;
    }
    const myTotal = this.session.table.scores[PLAYER_SEAT];
    const damage = Math.max(0, myTotal);
    const belowZero = myTotal < 0 ? ' A score below 0 counts as 0, so no damage.' : '';
    return h('div', { class: 'hand-result' },
      h('h2', {}, headline),
      h('div', { class: 'result-standings' },
        h('div', { class: 'result-row result-head' },
          h('span', { class: 'result-place' }, 'Place'),
          h('span', { class: 'result-name' }, ''),
          h('span', { class: 'result-hand' }, 'Hand'),
          h('span', { class: 'result-total' }, 'Total'),
        ),
        list,
      ),
      this.renderFeats(),
      finished ? null : this.renderBoonOffer(),
      breakdown,
      finished
        ? h('p', { class: 'result-damage' }, `You lose ${damage} HP, your total at this table.${belowZero}`)
        : h('p', { class: 'result-damage muted' },
          `The table goes on until someone reaches ${this.session.target}. Then you lose HP equal to your total`,
          myTotal < 0 ? '.' : ` (${damage} right now).`,
          belowZero),
      h('div', { class: 'actions' },
        finished
          ? h('button', { class: 'primary', onclick: () => this.leaveTable() }, 'Leave the table')
          : h('button', {
            class: 'primary',
            disabled: this.session.offer !== null,
            title: this.session.offer !== null ? 'Choose a boon or skip first.' : '',
            onclick: () => this.nextHand(),
          }, this.session.offer !== null ? 'Choose a boon first' : 'Next hand'),
      ),
    );
  }

  // -------------------------------------------------------------------------
  // Feats and table boons
  // -------------------------------------------------------------------------

  private renderFeats(): HTMLElement | null {
    const feats = this.session.lastFeats;
    if (feats.length === 0) {
      return null;
    }
    return h('div', { class: 'result-feats' },
      feats.map((id) => {
        const feat = FEATS[id];
        return h('div', { class: 'feat' },
          h('span', { class: 'feat-icon' }, feat.icon),
          h('div', { class: 'feat-text' },
            h('strong', {}, feat.name),
            h('span', {}, ` ${feat.description}`),
            h('div', { class: 'feat-reward' }, feat.reward),
          ),
        );
      }),
    );
  }

  private renderBoonCard(boon: BoonInstance, onclick: (() => void) | null, extraClass = ''): HTMLElement {
    const def = BOONS[boon.id];
    const attrs: Record<string, unknown> = {
      class: classes('boon-card', `rarity-${def.rarity}`, extraClass),
      type: 'button',
    };
    if (onclick === null) {
      attrs.disabled = true;
    } else {
      attrs.onclick = onclick;
    }
    return h('button', attrs,
      h('span', { class: 'boon-icon' }, def.icon),
      h('span', { class: 'boon-body' },
        h('span', { class: 'boon-name' }, def.name, h('span', { class: 'boon-rarity' }, RARITY_LABEL[def.rarity])),
        h('span', { class: 'boon-text' }, boonDescription(boon)),
      ),
    );
  }

  /** Why this hand gave a full offer, a Common-only one, none, or cost you a boon. */
  private standingNote(): HTMLElement | null {
    const lost = this.session.lostBoon;
    switch (this.session.lastStanding) {
      case 'best': {
        return h('div', { class: 'boon-standing good' }, 'Best hand at the table: any rarity can show up.');
      }
      case 'second': {
        return h('div', { class: 'boon-standing' }, 'Second best hand: Common boons only. Win the hand for a shot at Rare ones.');
      }
      case 'middle': {
        return h('div', { class: 'boon-standing' }, 'Third best hand: no boon this time. Finish first or second to get one.');
      }
      case 'worst': {
        return h('div', { class: 'boon-standing bad' }, lost !== null
          ? `Worst hand at the table: you lost ${BOONS[lost.id].icon} ${boonName(lost)}.`
          : 'Worst hand at the table: no boon. Had you held one, you would have lost it.');
      }
      default: {
        return null;
      }
    }
  }

  private renderBoonOffer(): HTMLElement {
    const offer = this.session.offer;
    const held = this.session.boons;
    const cap = BALANCE.boonCap;
    if (offer === null) {
      return h('div', { class: 'boon-offer done' },
        this.standingNote(),
        h('div', { class: 'boon-offer-title' }, `Your boons at this table (${held.length}/${cap})`),
        held.length === 0
          ? h('div', { class: 'muted small-text' }, 'None.')
          : h('div', { class: 'boon-held' }, held.map((b) => this.renderBoonCard(b, null, 'held'))),
      );
    }
    if (this.replacing !== null) {
      const incoming = offer.options[this.replacing];
      return h('div', { class: 'boon-offer' },
        h('div', { class: 'boon-offer-title' }, `You can hold ${cap} boons. Which one does ${BOONS[incoming.id].name} replace?`),
        h('div', { class: 'boon-options' },
          held.map((b, index) => this.renderBoonCard(b, () => this.takeBoon(this.replacing ?? 0, index), 'replace-target')),
        ),
        h('div', { class: 'boon-offer-actions' },
          h('button', { class: 'ghost small', onclick: () => {
            this.replacing = null;
            this.app.render();
          } }, 'Back'),
        ),
      );
    }
    const skip = this.session.skipReward(this.run.hp, this.run.maxHp);
    return h('div', { class: 'boon-offer' },
      this.standingNote(),
      h('div', { class: 'boon-offer-title' },
        'Choose a table boon',
        h('span', { class: 'boon-offer-sub' }, ` · lasts until this table ends · ${held.length}/${cap} held`),
      ),
      h('div', { class: 'boon-options' },
        offer.options.map((b, index) => this.renderBoonCard(b, () => {
          if (this.session.boonsFull) {
            this.replacing = index;
            this.app.render();
            return;
          }
          this.takeBoon(index, null);
        })),
      ),
      h('div', { class: 'boon-offer-actions' },
        offer.rerollsLeft > 0
          ? h('button', { class: 'ghost small', onclick: () => {
            this.session.rerollOffer();
            this.persist();
            this.app.render();
          } }, `🔄 Reroll (${offer.rerollsLeft})`)
          : null,
        h('button', { class: 'ghost small boon-skip', onclick: () => {
          const reward = this.session.skipOffer(this.run.hp, this.run.maxHp);
          this.addLog(reward.kind === 'heal'
            ? `You skipped the boon: +${reward.amount} HP when the table ends.`
            : `You skipped the boon: +${reward.amount} gold.`);
          this.persist();
          this.app.render();
        } }, skip.kind === 'heal' ? `Skip: +${skip.amount} HP` : `Skip: +${skip.amount} gold`),
      ),
    );
  }

  private takeBoon(index: number, replace: number | null): void {
    const offer = this.session.offer;
    if (offer === null) {
      return;
    }
    const boon = offer.options[index];
    const replaced = replace === null ? null : this.session.boons[replace];
    const reveal = this.session.chooseBoon(index, replace);
    this.replacing = null;
    const name = BOONS[boon.id].name;
    this.addLog(replaced === null || replaced === undefined
      ? `${BOONS[boon.id].icon} You took ${name} for this table.`
      : `${BOONS[boon.id].icon} You took ${name} for this table, in place of ${BOONS[replaced.id].name}.`);
    this.logReveal(reveal);
    this.persist();
    this.app.render();
  }

  /** Your table boons as small chips by your score. Tap one to see what it does. */
  private renderBoonChips(): HTMLElement | null {
    const boons = this.session.boons;
    if (boons.length === 0) {
      return null;
    }
    return h('div', { class: 'boon-chips' },
      boons.map((boon) => {
        const def = BOONS[boon.id];
        const chip = h('button', {
          type: 'button',
          class: classes('boon-chip', `rarity-${def.rarity}`),
          title: `${def.name}: ${boonDescription(boon)}`,
          'aria-label': `Table boon ${def.name}. Show what it does.`,
        }, def.icon);
        chip.addEventListener('click', (event) => {
          event.stopPropagation();
          toggleInfoPopover(`boon:${boon.id}`, chip, () => [
            h('div', { class: 'relic-popover-head' },
              h('span', { class: 'relic-popover-icon' }, def.icon),
              h('strong', {}, def.name),
              h('span', { class: classes('relic-popover-tag', `rarity-${def.rarity}`) }, RARITY_LABEL[def.rarity]),
            ),
            h('p', { class: 'relic-popover-text' }, boonDescription(boon)),
            h('p', { class: 'relic-popover-upgrade' }, 'Table boon: lasts until this table ends.'),
          ]);
        });
        return chip;
      }),
    );
  }

  /** Why one seat scored what it did this hand, one line per card group or rule. */
  private renderBreakdown(seat: number, points: number): HTMLElement[] {
    const lines = explainHandScore(this.session.hand, this.session.scoringRules(), seat);
    const who = seat === PLAYER_SEAT ? 'Your' : `${this.name(seat)}'s`;
    const title = h('div', { class: 'breakdown-title' },
      h('span', {}, `${who} points this hand`),
      h('span', { class: 'breakdown-sum' }, signed(points)),
    );
    const body = lines.length === 0
      ? [h('div', { class: 'breakdown-line muted' }, h('span', {}, 'No points taken.'), h('span', {}, ''))]
      : lines.map((line) => this.renderBreakdownLine(line));
    return [
      title,
      ...body,
      h('div', { class: 'breakdown-hint' }, 'Tap a player above to see how they scored.'),
    ];
  }

  private renderBreakdownLine(line: ScoreLine): HTMLElement {
    let label: string;
    let because: string[] = [];
    switch (line.kind) {
      case 'cards': {
        const first = line.cards[0];
        label = line.cards.length === 1
          ? cardLabel(first)
          : `${line.cards.length} × ${SUIT_SYMBOLS[first.suit]}`;
        because = line.modifiers.map((name) => modifierLabel(name, line.cards));
        break;
      }
      case 'adjustment': {
        label = modifierLabel(line.modifier, []);
        break;
      }
      case 'moonShot': {
        label = '🌕 Shot the moon: the others take the points';
        break;
      }
      case 'moon': {
        label = `🌕 ${this.name(line.shooter)} shot the moon`;
        because = line.modifiers;
        break;
      }
    }
    return h('div', { class: classes('breakdown-line', line.points < 0 && 'good', line.points > 0 && 'bad') },
      h('span', { class: 'breakdown-label' },
        label,
        because.length > 0 ? h('span', { class: 'breakdown-because' }, ` · ${because.join(', ')}`) : null,
      ),
      h('span', { class: 'breakdown-points' }, signed(line.points)),
    );
  }

  private speedControl(): HTMLElement {
    const speeds: Speed[] = ['normal', 'fast', 'instant'];
    return h('div', { class: 'speed', title: 'Animation speed' },
      speeds.map((s) => h('button', {
        class: classes('ghost', 'small', this.app.settings.speed === s && 'on'),
        onclick: () => this.app.updateSettings({ speed: s }),
      }, s === 'normal' ? '▶' : s === 'fast' ? '▶▶' : '⏭')),
    );
  }

  render(): HTMLElement {
    const hand = this.session.hand;
    const kind = this.setup.kind === 'boss' ? 'Boss table' : this.setup.kind === 'elite' ? 'Elite table' : 'Table';
    let playerTotal = this.session.table.scores[PLAYER_SEAT];
    if (hand.phase !== 'complete') {
      playerTotal += Math.max(0, currentHandPoints(hand, PLAYER_SEAT, this.session.rules));
    }
    const projected = this.run.hp - Math.max(0, playerTotal);
    const info = h('div', { class: 'table-info' },
      h('span', {}, `${kind} · to ${this.session.target}`),
      h('span', {}, `Hand ${hand.handNumber + 1}`),
      h('span', {}, hand.passDirection === 'hold' ? 'No pass' : `Pass ${hand.passDirection}`),
      this.speedControl(),
    );
    return h('div', { class: classes('screen', 'table-screen', `kind-${this.setup.kind}`) },
      runHeader(this.app, this.run, info, projected),
      this.setup.bossRule !== null
        ? h('div', { class: 'boss-banner' }, `${BOSSES[this.run.map.boss].portrait} ${BOSSES[this.run.map.boss].name}: ${this.setup.bossRule}`)
        : null,
      h('div', { class: 'felt' },
        this.renderOpponent(2),
        this.renderOpponent(1),
        this.renderTrick(),
        this.renderOpponent(3),
        h('div', { class: 'table-log' }, this.log.map((line, i) => h('div', { class: classes('log-line', i === 0 && 'latest') }, line))),
      ),
      this.renderPlayer(),
      this.handResult !== null ? h('div', { class: 'overlay' }, this.renderHandResult(this.handResult)) : null,
    );
  }
}

/** One row of the hand result standings. */
interface ResultRow {
  seat: number;
  el: HTMLElement;
  place: HTMLElement;
  total: HTMLElement;
}

/**
 * Seats from best (lowest score) to worst. Tied seats are ordered by where they
 * will end up after the count, then by their order before the hand, so tied
 * rows start out in place and only move when someone really passes another.
 */
function standingsOrder(scores: readonly number[], final: readonly number[], before: readonly number[]): number[] {
  return [0, 1, 2, 3].sort((a, b) => {
    if (scores[a] !== scores[b]) {
      return scores[a] - scores[b];
    }
    if (final[a] !== final[b]) {
      return final[a] - final[b];
    }
    if (before[a] !== before[b]) {
      return before[a] - before[b];
    }
    return a - b;
  });
}

/** Place at the table; tied seats share the better place. */
function placeOf(scores: readonly number[], seat: number): number {
  return 1 + scores.filter((score) => score < scores[seat]).length;
}

function ordinal(place: number): string {
  const suffixes: Record<number, string> = { 1: 'st', 2: 'nd', 3: 'rd' };
  return `${place}${suffixes[place] ?? 'th'}`;
}

function signed(points: number): string {
  if (points > 0) {
    return `+${points}`;
  }
  if (points < 0) {
    return `−${Math.abs(points)}`;
  }
  return '0';
}

/** Modifier names for display. Enchantments are named after their card ("Barbed 7H"), which the line already shows. */
function modifierLabel(name: string, cards: readonly Card[]): string {
  for (const card of cards) {
    const suffix = ` ${cardId(card)}`;
    if (name.endsWith(suffix)) {
      return name.slice(0, -suffix.length);
    }
  }
  return name;
}

const RARITY_LABEL: Record<'common' | 'rare' | 'legendary', string> = {
  common: 'Common',
  rare: 'Rare',
  legendary: 'Legendary',
};
