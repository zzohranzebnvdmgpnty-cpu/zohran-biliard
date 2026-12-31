/**
 * All dimensions are in SI units (metres, kilograms, seconds) and match a
 * regulation 9-foot table. Axes: x = table length, z = table width, y = up.
 * The cloth surface is the plane y = 0.
 */

export const BALL_RADIUS = 0.028575;
export const BALL_DIAMETER = BALL_RADIUS * 2;
export const BALL_MASS = 0.17;
export const BALL_COUNT = 16; // cue ball (0) + 15 numbered balls

/** Half-size of the playing area, measured between cushion noses. */
export const HALF_LENGTH = 1.27;
export const HALF_WIDTH = 0.635;

export const CUSHION_DEPTH = 0.05;
export const CUSHION_NOSE_HEIGHT = BALL_DIAMETER * 0.635;
export const RAIL_TOP = 0.047;
export const RAIL_WIDTH = 0.165;

/** x coordinate of the head string (break line) and the foot spot (rack apex). */
export const HEAD_STRING_X = -HALF_LENGTH / 2;
export const FOOT_SPOT_X = HALF_LENGTH / 2;

export const GRAVITY = 9.81;

export const PHYSICS = {
  /** Ball-ball contact. */
  ballRestitution: 0.95,
  ballFriction: 0.03,
  /** Cushion rebound is speed dependent: e = base - slope * normalSpeed. */
  cushionRestitutionBase: 0.86,
  cushionRestitutionSlope: 0.03,
  cushionRestitutionMin: 0.6,
  cushionFriction: 0.17,
  /** Cloth: kinetic (sliding), rolling and vertical-axis spin resistance. */
  slidingFriction: 0.2,
  rollingFriction: 0.0125,
  spinDeceleration: 11, // rad/s^2
  /** Below these limits a ball is considered at rest. */
  restSpeed: 0.006,
  restSpin: 0.6,
  /** Longest physics step (s) and largest distance travelled in one step (m). */
  maxStep: 1 / 240,
  maxTravel: 0.009,
  /** Step used to let the solver resolve balls that are touching. */
  contactStep: 1e-4,
} as const;

/** Cue strike. */
export const MIN_SHOT_SPEED = 0.25;
export const MAX_SHOT_SPEED = 8.2;
/** Furthest legal tip offset from centre as a fraction of the ball radius. */
export const MAX_TIP_OFFSET = 0.5;

/** Converts the 0..1 power value of the UI into a cue ball speed in m/s. */
export function powerToSpeed(power: number): number {
  const p = Math.min(1, Math.max(0, power));
  return MIN_SHOT_SPEED + (MAX_SHOT_SPEED - MIN_SHOT_SPEED) * Math.pow(p, 1.6);
}

export function speedToPower(speed: number): number {
  const t = (speed - MIN_SHOT_SPEED) / (MAX_SHOT_SPEED - MIN_SHOT_SPEED);
  return Math.pow(Math.min(1, Math.max(0, t)), 1 / 1.6);
}
