import { ApiError, fetchScores, isApiConfigured, type ScoreEntry } from '../api/client';
import { formatScore } from './dom';

/**
 * Rendert die Top-10-Liste in einen Container. Alle Texte werden per textContent gesetzt
 * (kein innerHTML mit Nutzerdaten -> kein XSS).
 */
export class LeaderboardView {
  private requestId = 0;

  constructor(private readonly container: HTMLElement) {}

  async load(highlightId?: number): Promise<ScoreEntry[] | null> {
    const myRequest = ++this.requestId;
    if (!isApiConfigured()) {
      this.renderOffline('Die Online-Bestenliste ist in dieser Version nicht konfiguriert.', false);
      return null;
    }
    this.renderMessage('Lade Bestenliste …');
    try {
      const entries = await fetchScores(10);
      if (myRequest !== this.requestId) return entries;
      this.renderEntries(entries, highlightId);
      return entries;
    } catch (err) {
      if (myRequest !== this.requestId) return null;
      const msg = err instanceof ApiError && err.kind === 'network' ? 'Bestenliste nicht erreichbar.' : 'Bestenliste derzeit nicht verfügbar.';
      this.renderOffline(msg, true, highlightId);
      return null;
    }
  }

  private renderMessage(text: string): void {
    this.container.replaceChildren();
    const div = document.createElement('div');
    div.className = 'lb-message';
    div.textContent = text;
    this.container.appendChild(div);
  }

  private renderOffline(text: string, retry: boolean, highlightId?: number): void {
    this.container.replaceChildren();
    const div = document.createElement('div');
    div.className = 'lb-message';
    const pill = document.createElement('span');
    pill.className = 'offline-pill';
    pill.textContent = 'offline';
    const p = document.createElement('p');
    p.textContent = text;
    div.append(pill, p);
    if (retry) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-ghost';
      btn.textContent = 'Erneut versuchen';
      btn.addEventListener('click', () => void this.load(highlightId));
      div.appendChild(btn);
    }
    this.container.appendChild(div);
  }

  private renderEntries(entries: ScoreEntry[], highlightId?: number): void {
    if (entries.length === 0) {
      this.renderMessage('Noch keine Einträge – sei der Erste!');
      return;
    }
    const ol = document.createElement('ol');
    ol.className = 'lb-list';
    entries.forEach((e, i) => {
      const li = document.createElement('li');
      li.className = 'lb-row';
      if (highlightId && e.id === highlightId) li.classList.add('me');
      const rank = document.createElement('span');
      rank.className = 'lb-rank';
      rank.textContent = String(i + 1);
      const name = document.createElement('span');
      name.className = 'lb-name';
      name.textContent = e.name;
      const round = document.createElement('span');
      round.className = 'lb-round';
      round.textContent = `R${e.round}`;
      const score = document.createElement('span');
      score.className = 'lb-score';
      score.textContent = formatScore(e.score);
      li.append(rank, name, round, score);
      ol.appendChild(li);
    });
    this.container.replaceChildren(ol);
  }
}
