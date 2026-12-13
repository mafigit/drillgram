import type { Tutorial } from '@drillgram/model'
import checkpoints from './checkpoints.json'
import { START } from './seeds'
import m00 from './modules/m00'
import m01 from './modules/m01'
import m02 from './modules/m02'
import m03 from './modules/m03'
import m04 from './modules/m04'
import m05 from './modules/m05'
import m06 from './modules/m06'
import m07 from './modules/m07'
import m08 from './modules/m08'
import m09 from './modules/m09'
import m10 from './modules/m10'
import m11 from './modules/m11'
import m12 from './modules/m12'
import m13 from './modules/m13'
import m14 from './modules/m14'
import m15 from './modules/m15'
import m16 from './modules/m16'

// The C4 course (Tutorial 6/11 onwards): 17 modules, 0 to 16, each in a file of its own under
// modules/, so that each can be written without touching the others. The example is Bike Share
// (bikeShare.ts); the course starts from `START`, and each module's checkpoint is the one before
// with that module's seeds and solutions played (the integrity test writes them,
// __tests__/c4Course.spec.ts).

export const c4Tutorial: Tutorial = {
  id: 'c4',
  name: 'The C4 model',
  about: 'Learn to draw software architecture that explains itself, from the first sketch to a whole landscape, on Bike Share, a made-up city bike-sharing company.',
  start: START,
  checkpoints,
  // The second step of "How a course works" shows the hints and what they say (J166).
  hintsFrom: 'course-hints',
  modules: [m00, m01, m02, m03, m04, m05, m06, m07, m08, m09, m10, m11, m12, m13, m14, m15, m16],
}
