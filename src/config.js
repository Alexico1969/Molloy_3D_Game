// Sizes are in metres (three.js units). Change them here and the whole level adapts.
export const ROOM_SIZE = 10;     // rooms are square
export const WALL_H = 3.2;
export const WALL_T = 0.2;
export const DOOR_W = 1.6;
export const DOOR_H = 2.3;
export const CORRIDOR_LEN = 3;   // flat hallway between two rooms
export const STAIR_LEN = 7;      // horizontal length of a staircase
export const FLOOR_H = 3.6;      // height of one storey
export const WALK_SPEED = 2.2;   // metres per second

export const DIRS = {
  north: { x: 0, z: -1 },
  south: { x: 0, z: 1 },
  east: { x: 1, z: 0 },
  west: { x: -1, z: 0 },
};

export const OPPOSITE = { north: 'south', south: 'north', east: 'west', west: 'east' };
