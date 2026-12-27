import type * as T from "three";
import type { Sfx } from "./audio";

/** Anything large the player's sword, blast and leap can damage. */
export type Beast = {
  name: string;
  readonly hp: number;
  max: number;
  readonly dead: boolean;
  readonly engaged: boolean;
  pos: T.Vector3;
  hitSpheres(): { p: T.Vector3; r: number }[];
  damage(d: number): boolean;
};

export type Host = {
  sfx: Sfx;
  shake(n: number): void;
  hurt(d: number, fx: number, fz: number): void;
  say(text: string, seconds?: number): void;
};
