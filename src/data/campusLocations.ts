export type FloorId = 'G' | '1' | '2';

export interface Vec3Tuple {
  x: number;
  y: number;
  z: number;
}

export interface GuideQuestion {
  id: string;
  label: string;
  targetId: string;
  action?: 'tour' | 'free_roam' | 'navigate';
}

export interface CampusLocation {
  id: string;
  code: string;
  name: string;
  shortName: string;
  floor: FloorId;
  category: 'exterior' | 'academic' | 'admin' | 'facility' | 'hall' | 'faculty';
  /** Approximate standing position for visitor camera floor anchor (Three.js Y-up) */
  pos: Vec3Tuple;
  /** Position where the 3D teacher stands and turns to present */
  teacherPos: Vec3Tuple;
  /** Camera position upon arrival (eye height added cleanly or explicit) */
  camPos: Vec3Tuple;
  /** Camera look-at target upon arrival */
  lookAt: Vec3Tuple;
  /** Dialogue spoken/shown by the Campus Guide */
  description: string;
  /** Color accent used on the circular Bitmap Nav-Map */
  mapColor: string;
  /** Map pin coordinates in Three.js world space (X, Z) */
  pinX: number;
  pinZ: number;
  /** Contextual 3 questions shown after arriving here */
  questions: GuideQuestion[];
}

export const FULL_TOUR_SEQUENCE: string[] = [
  'rotunda',
  'admin_offices',
  'auditorium',
  'canteen',
  'library',
  'lecture_hall',
  'computer_labs',
  'faculty_room',
  'courtyard',
];

export const CAMPUS_LOCATIONS: Record<string, CampusLocation> = {
  main_gate: {
    id: 'main_gate',
    code: 'GATE',
    name: 'Main Campus Gate',
    shortName: 'Main Gate',
    floor: 'G',
    category: 'exterior',
    pos: { x: 0, y: 0.0, z: 61.2 },
    teacherPos: { x: 1.55, y: 0.0, z: 57.6 },
    camPos: { x: 0, y: 1.92, z: 61.2 },
    lookAt: { x: 0.4, y: 2.1, z: 32.0 },
    description: 'Welcome! Walk with Arrow keys or WASD anytime. Where would you like me to guide you?',
    mapColor: '#f59e0b',
    pinX: 0,
    pinZ: 56,
    questions: [
      { id: 'q_f1_lib', label: 'Guide me to the 1st Floor & Library', targetId: 'library', action: 'navigate' },
      { id: 'q_admin', label: 'Where are Admissions & Admin Offices?', targetId: 'admin_offices', action: 'navigate' },
      { id: 'q_tour', label: 'Start guided Campus Tour', targetId: 'rotunda', action: 'tour' },
    ],
  },
  rotunda: {
    id: 'rotunda',
    code: 'ATR',
    name: 'Rotunda & Reception',
    shortName: 'Reception',
    floor: 'G',
    category: 'admin',
    pos: { x: 0, y: 0.85, z: 7.5 },
    teacherPos: { x: 1.8, y: 0.85, z: 3.2 },
    camPos: { x: -0.6, y: 2.35, z: 9.8 },
    lookAt: { x: 0.6, y: 2.6, z: -2.0 },
    description:
      'You are inside the Central Rotunda beneath the concrete dome. Reception handles visitor passes, while wings lead to the Auditorium, Canteen, and Admin Offices.',
    mapColor: '#38bdf8',
    pinX: 0,
    pinZ: 4,
    questions: [
      { id: 'r_aud', label: 'Show me G01 Auditorium', targetId: 'auditorium', action: 'navigate' },
      { id: 'r_can', label: 'Take me to G02 Canteen & Cafe', targetId: 'canteen', action: 'navigate' },
      { id: 'r_adm', label: 'Visit G03 Admissions & Staff Room', targetId: 'admin_offices', action: 'navigate' },
    ],
  },
  auditorium: {
    id: 'auditorium',
    code: 'G01',
    name: 'G01 Auditorium',
    shortName: 'Auditorium',
    floor: 'G',
    category: 'hall',
    pos: { x: 19.5, y: 0.85, z: 4.5 },
    teacherPos: { x: 21.8, y: 0.85, z: 6.2 },
    camPos: { x: 18.0, y: 2.7, z: 2.5 },
    lookAt: { x: 26.0, y: 2.0, z: 12.5 },
    description:
      'Welcome to G01 Auditorium — our main venue for convocations, keynote talks, and cultural events on the Ground Floor.',
    mapColor: '#a78bfa',
    pinX: 25,
    pinZ: 9,
    questions: [
      { id: 'a_adm', label: 'Head to G03 Admissions & Offices', targetId: 'admin_offices', action: 'navigate' },
      { id: 'a_lib', label: 'Go upstairs to 101 Grand Library', targetId: 'library', action: 'navigate' },
      { id: 'a_can', label: 'Check out G02 Canteen & Cafe', targetId: 'canteen', action: 'navigate' },
    ],
  },
  canteen: {
    id: 'canteen',
    code: 'G02',
    name: 'G02 Canteen & Cafe',
    shortName: 'Canteen',
    floor: 'G',
    category: 'facility',
    pos: { x: -19.5, y: 0.85, z: 3.0 },
    teacherPos: { x: -21.5, y: 0.85, z: 5.5 },
    camPos: { x: -17.5, y: 2.55, z: 1.5 },
    lookAt: { x: -28.0, y: 1.5, z: 10.5 },
    description:
      'Here is G02 Canteen & Cafe. Students gather here between lectures for fresh meals, coffee, and group discussions.',
    mapColor: '#fb923c',
    pinX: -25,
    pinZ: 8,
    questions: [
      { id: 'c_lib', label: 'Walk up to 101 Grand Library', targetId: 'library', action: 'navigate' },
      { id: 'c_wc', label: 'Where are the Ground Floor Washrooms?', targetId: 'gf_washrooms', action: 'navigate' },
      { id: 'c_rot', label: 'Return to Central Reception', targetId: 'rotunda', action: 'navigate' },
    ],
  },
  admin_offices: {
    id: 'admin_offices',
    code: 'G03',
    name: 'G03 Admissions & Admin',
    shortName: 'Admissions',
    floor: 'G',
    category: 'admin',
    pos: { x: 20.5, y: 0.85, z: -4.2 },
    teacherPos: { x: 23.2, y: 0.85, z: -6.2 },
    camPos: { x: 18.2, y: 2.45, z: -3.5 },
    lookAt: { x: 27.5, y: 1.8, z: -9.5 },
    description:
      'This is G03 Admissions, Admin & the Principal’s Executive Cabin. Walk straight past the reception desks to visit the Principal’s Desk, wooden safebox, or the Staff Meeting Room next door.',
    mapColor: '#34d399',
    pinX: 22,
    pinZ: -7,
    questions: [
      { id: 'ad_stf', label: 'Show me G03B Staff Meeting Room', targetId: 'staff_meeting', action: 'navigate' },
      { id: 'ad_f1', label: 'Head up to 1st Floor Lecture Hall', targetId: 'lecture_hall', action: 'navigate' },
      { id: 'ad_gate', label: 'Walk back to the Main Gate', targetId: 'main_gate', action: 'navigate' },
    ],
  },
  staff_meeting: {
    id: 'staff_meeting',
    code: 'G03B',
    name: 'G03B Staff Meeting Room',
    shortName: 'Staff Room',
    floor: 'G',
    category: 'faculty',
    pos: { x: 26.8, y: 0.85, z: -6.2 },
    teacherPos: { x: 28.5, y: 0.85, z: -9.0 },
    camPos: { x: 25.5, y: 2.45, z: -5.2 },
    lookAt: { x: 31.2, y: 1.4, z: -12.0 },
    description:
      'G03B is the Ground Floor Staff Meeting & Conference Room, equipped with a presentation display, climate control, and executive seating.',
    mapColor: '#10b981',
    pinX: 30,
    pinZ: -11,
    questions: [
      { id: 'sm_fac', label: 'Visit 204 Faculty Cubicles (2nd Floor)', targetId: 'faculty_room', action: 'navigate' },
      { id: 'sm_lib', label: 'Go to 101 Grand Library (1st Floor)', targetId: 'library', action: 'navigate' },
      { id: 'sm_rot', label: 'Back to Central Reception', targetId: 'rotunda', action: 'navigate' },
    ],
  },
  gf_washrooms: {
    id: 'gf_washrooms',
    code: 'G04',
    name: 'G04 Boys & Girls Washrooms',
    shortName: 'Washrooms',
    floor: 'G',
    category: 'facility',
    pos: { x: -7.3, y: 0.85, z: -9.5 },
    teacherPos: { x: -7.3, y: 0.85, z: -12.6 },
    camPos: { x: -7.3, y: 2.55, z: -8.2 },
    lookAt: { x: -3.8, y: 1.5, z: -12.8 },
    description: 'Separate Boys (west) and Girls (east) washrooms sit off the public North Hallway on every floor — with real-time vanity mirrors, 3 private stalls, and zero entry through the Library.',
    mapColor: '#3b82f6',
    pinX: -7.3,
    pinZ: -13.5,
    questions: [
      { id: 'gw_can', label: 'Visit G02 Canteen & Cafe', targetId: 'canteen', action: 'navigate' },
      { id: 'gw_lib', label: 'Go up to 101 Grand Library', targetId: 'library', action: 'navigate' },
      { id: 'gw_cy', label: 'Step out to Rear Courtyard', targetId: 'courtyard', action: 'navigate' },
    ],
  },
  library: {
    id: 'library',
    code: '101',
    name: '101 Grand Library',
    shortName: 'Library',
    floor: '1',
    category: 'academic',
    pos: { x: -17.5, y: 5.2, z: 7.5 },
    teacherPos: { x: -19.5, y: 5.2, z: 3.0 },
    camPos: { x: -16.5, y: 7.1, z: 9.2 },
    lookAt: { x: -28.0, y: 6.2, z: -2.5 },
    description:
      'Welcome to the First Floor! This is 101 Grand Library — quiet study tables and rows of walnut bookcases overlooking the atrium.',
    mapColor: '#eab308',
    pinX: -24,
    pinZ: 2,
    questions: [
      { id: 'l_lec', label: 'Cross over to 102 Lecture Hall', targetId: 'lecture_hall', action: 'navigate' },
      { id: 'l_sem', label: 'See 103 Seminar Hall', targetId: 'seminar_hall', action: 'navigate' },
      { id: 'l_lab', label: 'Head up to 201 Computer Labs (2F)', targetId: 'computer_labs', action: 'navigate' },
    ],
  },
  lecture_hall: {
    id: 'lecture_hall',
    code: '102',
    name: '102 Modern Lecture Hall',
    shortName: 'Lecture Hall',
    floor: '1',
    category: 'academic',
    pos: { x: 24.5, y: 5.2, z: 3.2 },
    teacherPos: { x: 23.0, y: 5.2, z: 6.8 },
    camPos: { x: 25.6, y: 7.4, z: 2.0 },
    lookAt: { x: 25.8, y: 6.3, z: 14.5 },
    description:
      'Room 102 is our Modern Lecture Hall with tiered benches, acoustic wall paneling, podium microphone, and sunlit campus windows.',
    mapColor: '#60a5fa',
    pinX: 25,
    pinZ: 9,
    questions: [
      { id: 'lh_sem', label: 'Visit 103 Seminar Hall', targetId: 'seminar_hall', action: 'navigate' },
      { id: 'lh_mph', label: 'Go up to 202 Multi-Purpose Hall', targetId: 'mph', action: 'navigate' },
      { id: 'lh_lib', label: 'Return to 101 Grand Library', targetId: 'library', action: 'navigate' },
    ],
  },
  seminar_hall: {
    id: 'seminar_hall',
    code: '103',
    name: '103 Seminar Hall',
    shortName: 'Seminar Hall',
    floor: '1',
    category: 'hall',
    pos: { x: 19.5, y: 5.2, z: -9.5 },
    teacherPos: { x: 22.8, y: 5.2, z: -9.8 },
    camPos: { x: 18.6, y: 7.1, z: -9.7 },
    lookAt: { x: 34.0, y: 6.6, z: -9.7 },
    description:
      '103 Seminar Hall hosts department symposiums, guest workshops, and research presentations with 36 dedicated seats and a central aisle.',
    mapColor: '#c084fc',
    pinX: 26,
    pinZ: -10,
    questions: [
      { id: 'sh_lab', label: 'Head to 201 Computer Labs (2F)', targetId: 'computer_labs', action: 'navigate' },
      { id: 'sh_fac', label: 'Visit 204 Faculty Room (2F)', targetId: 'faculty_room', action: 'navigate' },
      { id: 'sh_lib', label: 'Back to 101 Grand Library', targetId: 'library', action: 'navigate' },
    ],
  },
  computer_labs: {
    id: 'computer_labs',
    code: '201',
    name: '201 Computer Labs',
    shortName: 'Computer Labs',
    floor: '2',
    category: 'academic',
    pos: { x: 20.5, y: 10.0, z: 2.2 },
    teacherPos: { x: 21.8, y: 10.0, z: 5.8 },
    camPos: { x: 19.5, y: 11.7, z: 1.2 },
    lookAt: { x: 27.0, y: 10.9, z: 11.0 },
    description:
      'Welcome to the Second Floor! 201 Computer Labs features glass partition walls, high-performance workstations, and ergonomic swivel seating.',
    mapColor: '#22d3ee',
    pinX: 25,
    pinZ: 9,
    questions: [
      { id: 'cl_mph', label: 'Explore 202 Multi-Purpose Hall', targetId: 'mph', action: 'navigate' },
      { id: 'cl_fac', label: 'See 204 Faculty Cubicles', targetId: 'faculty_room', action: 'navigate' },
      { id: 'cl_cy', label: 'Head out to Rear Courtyard', targetId: 'courtyard', action: 'navigate' },
    ],
  },
  mph: {
    id: 'mph',
    code: '202',
    name: '202 Multi-Purpose Hall',
    shortName: 'Multi-Purpose',
    floor: '2',
    category: 'hall',
    pos: { x: 17.3, y: 10.0, z: -7.5 },
    teacherPos: { x: 19.1, y: 10.0, z: -10.5 },
    camPos: { x: 16.7, y: 11.6, z: -6.8 },
    lookAt: { x: 23.8, y: 11.5, z: -13.2 },
    description:
      '202 Multi-Purpose Hall blends Scandinavian birch ceilings with stepped seating for design reviews, club showcases, and workshops.',
    mapColor: '#f472b6',
    pinX: 22.3,
    pinZ: -11,
    questions: [
      { id: 'm_fac', label: 'Visit 204 Faculty Room', targetId: 'faculty_room', action: 'navigate' },
      { id: 'm_lab', label: 'Check out 201 Computer Labs', targetId: 'computer_labs', action: 'navigate' },
      { id: 'm_gate', label: 'Return to Main Gate', targetId: 'main_gate', action: 'navigate' },
    ],
  },
  faculty_room: {
    id: 'faculty_room',
    code: '204',
    name: '204 Faculty Room',
    shortName: 'Faculty Room',
    floor: '2',
    category: 'faculty',
    pos: { x: -20.5, y: 10.0, z: -2.2 },
    teacherPos: { x: -22.2, y: 10.0, z: -4.6 },
    camPos: { x: -19.8, y: 11.9, z: -1.5 },
    lookAt: { x: -27.5, y: 10.7, z: -4.5 },
    description:
      '204 is the Second Floor Faculty Room featuring warm fluted cubicles, cognac chairs, and quiet workspace for professors and advisors.',
    mapColor: '#14b8a6',
    pinX: -25,
    pinZ: -4,
    questions: [
      { id: 'fr_lab', label: 'Visit 201 Computer Labs', targetId: 'computer_labs', action: 'navigate' },
      { id: 'fr_cy', label: 'Walk outside to Rear Courtyard', targetId: 'courtyard', action: 'navigate' },
      { id: 'fr_gate', label: 'Back to Main Campus Gate', targetId: 'main_gate', action: 'navigate' },
    ],
  },
  courtyard: {
    id: 'courtyard',
    code: 'YARD',
    name: 'Rear Courtyard & Turf',
    shortName: 'Courtyard',
    floor: 'G',
    category: 'exterior',
    pos: { x: 0, y: 0.15, z: -34.0 },
    teacherPos: { x: 2.2, y: 0.15, z: -28.0 },
    camPos: { x: 0.0, y: 2.6, z: -38.0 },
    lookAt: { x: 0.0, y: 7.5, z: -4.0 },
    description:
      'Here is the shaded Rear Courtyard overlooking the concrete dome, with outdoor seating umbrellas and direct access to the Sports Turf.',
    mapColor: '#4ade80',
    pinX: 0,
    pinZ: -32,
    questions: [
      { id: 'cy_turf', label: 'See the Sports Turf', targetId: 'sports_turf', action: 'navigate' },
      { id: 'cy_rot', label: 'Go inside to Central Reception', targetId: 'rotunda', action: 'navigate' },
      { id: 'cy_gate', label: 'Return to Main Gate', targetId: 'main_gate', action: 'navigate' },
    ],
  },
  sports_turf: {
    id: 'sports_turf',
    code: 'TURF',
    name: 'Sports Turf',
    shortName: 'Sports Turf',
    floor: 'G',
    category: 'exterior',
    pos: { x: 48.0, y: 0.15, z: 4.0 },
    teacherPos: { x: 44.5, y: 0.15, z: 2.5 },
    camPos: { x: 47.0, y: 4.5, z: 16.0 },
    lookAt: { x: 58.0, y: 1.5, z: -4.0 },
    description:
      'Our all-weather Sports Turf sits on the east perimeter alongside campus parking — ideal for athletics and student tournaments.',
    mapColor: '#22c55e',
    pinX: 52,
    pinZ: 2,
    questions: [
      { id: 'st_gate', label: 'Walk back to Main Gate', targetId: 'main_gate', action: 'navigate' },
      { id: 'st_rot', label: 'Go inside to Reception', targetId: 'rotunda', action: 'navigate' },
      { id: 'st_lib', label: 'Visit 101 Grand Library', targetId: 'library', action: 'navigate' },
    ],
  },
};

export const MAP_PINS_BY_FLOOR: Record<FloorId, CampusLocation[]> = {
  G: Object.values(CAMPUS_LOCATIONS).filter((l) => l.floor === 'G'),
  '1': Object.values(CAMPUS_LOCATIONS).filter((l) => l.floor === '1'),
  '2': Object.values(CAMPUS_LOCATIONS).filter((l) => l.floor === '2'),
};

/**
 * Generates exact floor-grounded, doorway-aligned waypoints using the REAL
 * U-shaped zig-zag switchback staircases (GF <-> F1 <-> F2) so neither the
 * teacher guide nor directional arrows ever float or clip through walls/slabs.
 * Remember Blender -> Three.js mapping: (x, y, z)_B -> (x, z, -y)_T.
 */
function pushWestZigZagGFtoF1(pts: Vec3Tuple[], goingUp: boolean): void {
  // ArchFix_Stair_W_G1: Entry z=+5.80, Mid-Landing z=-2.55 (y=2.53), Outer x=-12.23, Inner x=-10.97
  const route: Vec3Tuple[] = goingUp
    ? [
        { x: -12.23, y: 0.06, z: 6.45 },
        { x: -12.23, y: 0.06, z: 5.8 },
        { x: -12.23, y: 1.3, z: 1.6 },
        { x: -12.23, y: 2.53, z: -2.2 },
        { x: -12.23, y: 2.53, z: -2.75 },
        { x: -10.97, y: 2.53, z: -2.75 },
        { x: -10.97, y: 2.53, z: -2.2 },
        { x: -10.97, y: 3.76, z: 1.6 },
        { x: -10.97, y: 5.01, z: 5.8 },
        { x: -10.97, y: 5.01, z: 6.85 },
      ]
    : [
        { x: -10.97, y: 5.01, z: 6.85 },
        { x: -10.97, y: 5.01, z: 5.8 },
        { x: -10.97, y: 3.76, z: 1.6 },
        { x: -10.97, y: 2.53, z: -2.2 },
        { x: -10.97, y: 2.53, z: -2.75 },
        { x: -12.23, y: 2.53, z: -2.75 },
        { x: -12.23, y: 2.53, z: -2.2 },
        { x: -12.23, y: 1.3, z: 1.6 },
        { x: -12.23, y: 0.06, z: 5.8 },
        { x: -12.23, y: 0.06, z: 6.45 },
      ];
  pts.push(...route);
}

function pushWestZigZagF1toF2(pts: Vec3Tuple[], goingUp: boolean): void {
  // ArchFix_Stair_W_12: Entry z=+6.30, Mid-Landing z=+13.40 (y=7.40), Outer x=-12.23, Inner x=-10.97
  const route: Vec3Tuple[] = goingUp
    ? [
        { x: -12.23, y: 5.01, z: 5.65 },
        { x: -12.23, y: 5.01, z: 6.3 },
        { x: -12.23, y: 6.2, z: 9.8 },
        { x: -12.23, y: 7.41, z: 13.0 },
        { x: -12.23, y: 7.41, z: 13.5 },
        { x: -10.97, y: 7.41, z: 13.5 },
        { x: -10.97, y: 7.41, z: 13.0 },
        { x: -10.97, y: 8.6, z: 9.8 },
        { x: -10.97, y: 9.81, z: 6.3 },
        { x: -10.97, y: 9.81, z: 5.4 },
      ]
    : [
        { x: -10.97, y: 9.81, z: 5.4 },
        { x: -10.97, y: 9.81, z: 6.3 },
        { x: -10.97, y: 8.6, z: 9.8 },
        { x: -10.97, y: 7.41, z: 13.0 },
        { x: -10.97, y: 7.41, z: 13.5 },
        { x: -12.23, y: 7.41, z: 13.5 },
        { x: -12.23, y: 7.41, z: 13.0 },
        { x: -12.23, y: 6.2, z: 9.8 },
        { x: -12.23, y: 5.01, z: 6.3 },
        { x: -12.23, y: 5.01, z: 5.65 },
      ];
  pts.push(...route);
}

function floorSlabY(fl: FloorId): number {
  return fl === '2' ? 9.81 : fl === '1' ? 5.01 : 0.06;
}

export function buildNavigationWaypoints(
  fromPos: Vec3Tuple,
  fromFloor: FloorId,
  target: CampusLocation
): Vec3Tuple[] {
  const pts: Vec3Tuple[] = [{ x: fromPos.x, y: fromPos.y, z: fromPos.z }];

  const isExteriorSouth = fromPos.z > 22;
  const targetIsExteriorSouth = target.pos.z > 22;
  const isExteriorNorth = fromPos.z < -22;
  const targetIsExteriorNorth = target.pos.z < -22;

  // Step 1: Enter through main front doors if starting outside south
  if (isExteriorSouth && !targetIsExteriorSouth && target.id !== 'sports_turf') {
    pts.push({ x: 0, y: 0.06, z: 36 });
    pts.push({ x: 0, y: 0.06, z: 19.0 });
    pts.push({ x: 0, y: 0.06, z: 8.5 });
  }

  // Step 2: Walk down real zig-zag stairs if transitioning floors
  const effectiveFromFloor: FloorId = isExteriorSouth ? 'G' : fromFloor;
  const effectiveTargetFloor: FloorId = targetIsExteriorSouth || targetIsExteriorNorth ? 'G' : target.floor;

  if (effectiveFromFloor !== effectiveTargetFloor) {
    const startY = floorSlabY(effectiveFromFloor);
    // Walk cleanly into West atrium hub first (clear of rotunda columns)
    pts.push({ x: -8.5, y: startY, z: 6.8 });

    if (effectiveFromFloor === 'G' && effectiveTargetFloor === '1') {
      pushWestZigZagGFtoF1(pts, true);
    } else if (effectiveFromFloor === 'G' && effectiveTargetFloor === '2') {
      pushWestZigZagGFtoF1(pts, true);
      pts.push({ x: -11.6, y: 5.01, z: 5.9 });
      pushWestZigZagF1toF2(pts, true);
    } else if (effectiveFromFloor === '1' && effectiveTargetFloor === 'G') {
      pushWestZigZagGFtoF1(pts, false);
    } else if (effectiveFromFloor === '1' && effectiveTargetFloor === '2') {
      pushWestZigZagF1toF2(pts, true);
    } else if (effectiveFromFloor === '2' && effectiveTargetFloor === '1') {
      pushWestZigZagF1toF2(pts, false);
    } else if (effectiveFromFloor === '2' && effectiveTargetFloor === 'G') {
      pushWestZigZagF1toF2(pts, false);
      pts.push({ x: -11.6, y: 5.01, z: 6.5 });
      pushWestZigZagGFtoF1(pts, false);
    }

    const endY = floorSlabY(effectiveTargetFloor);
    pts.push({ x: -7.5, y: endY, z: 6.6 });
    pts.push({ x: 0, y: endY, z: 4.5 });
  } else if (
    !targetIsExteriorSouth &&
    !targetIsExteriorNorth &&
    !isExteriorNorth &&
    Math.hypot(target.pos.x - fromPos.x, target.pos.z - fromPos.z) > 18
  ) {
    pts.push({ x: 0, y: floorSlabY(effectiveTargetFloor), z: 4.5 });
  }

  // Step 3: Route cleanly through the open Admin Block corridor (X=16..21, Z=-2.2)
  if (target.id === 'admin_offices' || target.id === 'staff_meeting') {
    pts.push({ x: 14.5, y: 0.06, z: -2.2 });
    pts.push({ x: 21.0, y: 0.06, z: -2.2 });
  }

  // Step 4: Leave building through front doors if going to main gate
  if (!isExteriorSouth && targetIsExteriorSouth) {
    pts.push({ x: 0, y: 0.06, z: 12.0 });
    pts.push({ x: 0, y: 0.06, z: 22.0 });
    pts.push({ x: 0, y: 0.06, z: 40.0 });
  }

  // Step 5: Sports turf exterior detour
  if (target.id === 'sports_turf') {
    pts.push({ x: 18, y: 0.06, z: 34 });
    pts.push({ x: 42, y: 0.06, z: 26 });
  }

  // Step 6: Courtyard rear exit detour
  if (target.id === 'courtyard' && !isExteriorNorth) {
    pts.push({ x: 0, y: 0.06, z: -12 });
    pts.push({ x: 0, y: 0.06, z: -24 });
  }

  pts.push({ x: target.teacherPos.x, y: floorSlabY(target.floor), z: target.teacherPos.z });
  return pts;
}
