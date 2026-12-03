import type { ToolId } from './config';

/** Befehle des Admins, die der Spieler-Client auf die laufende Partie anwendet (kommen vom Server, siehe worker/src/players.ts). */
export type RemoteCommand =
  | { type: 'give'; wood: number; stone: number }
  | { type: 'tool'; tool: ToolId; level: number }
  | { type: 'tools'; level: number }
  | { type: 'message'; text: string };
