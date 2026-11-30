/**
 * courses.js — ek hi jagah par poori course list, headings ke sath.
 *
 * Har group ka apna certificate template hota hai:
 *   template 'osheq'  -> green OSHEQ design (jaise uploaded PDF: EB Garamond + Montserrat) — First Aid
 *   template 'oshas'  -> naya OSHAS image design (navy + red, serif) — baqi saare courses
 *
 * Course names bilkul waise hi likhe gaye hain jaise approved list me hain —
 * koi spelling change nahi, koi shortening nahi.
 */

const GROUPS = [
  {
    group: 'First Aid',
    template: 'osheq',
    courses: [
      'Level 1 Award in Occupational First Aid (OFA-1)',
      'Level 2 Award in First Aid at Workplace',
      'International Level 3 Award in First Aid at Work',
      'Emergency Planning, Response & Rescue',
      'First Aid & CPR',
      'Advanced Cardiac Life Support (ACLS)',
      'Pediatric Advanced Life Support (PALS)',
    ],
  },
  {
    group: 'HAZWOPER',
    template: 'oshas',
    courses: [
      '8 Hours HAZWOPER Refresher Training',
      '24 Hours HAZWOPER Training',
      '40 Hours HAZWOPER Training',
    ],
  },
  {
    group: 'Fire Safety',
    template: 'oshas',
    courses: [
      'International Level 2 Award in Fire Safety',
      'International Level 1 (BASIC) Award in Fire Safety',
      'International Level 3 Award in Fire Safety Management',
      'Fire Warden',
      'Fire Watcher',
      'Level 4 Diploma in Fire Safety Management',
      'Certified Fire Fighter I',
      'Fire Safety and Prevention',
    ],
  },
  {
    group: 'Rigging and Lifting',
    template: 'oshas',
    courses: [
      'Scaffolding Inspector',
      'Rigging & Lifting Supervisor',
      'Scaffold Erection & Dismantling',
      'Rigger-III',
      'Rigger-II',
      'Rigger-I',
      'Level 3 Award in Scaffolding Inspection',
      'Level 1 Award in Scaffolding Safety',
      'Scaffolding Supervisor',
      'Level 3 Award in Rigging and Lifting',
      'Level 2 Award in Crane Lifting Operations',
      'Advanced Diploma in Scaffolding for Managers (Level-IV)',
      'Level 1 Award in Crane Lifting',
    ],
  },
  {
    group: 'Oil and Gas',
    template: 'oshas',
    courses: [
      'Rig Safety Officer',
      'International Certificate in Oil and Gas Safety',
      'Hydrogen Sulphide (H2S) Safety',
      'Authorised Gas Testing Training',
      'Level 3 Award in Oil and Gas Safety',
      'Basic Offshore Safety Induction & Emergency Training(BOSIET)',
      'Offshore Oil & Gas Safety',
      'OSHA 48 Hours Oil and Gas Industry',
      'Level 2 Award in Self-Contained Breathing Apparatus (SCBA)',
    ],
  },
  {
    group: 'Environmental Management',
    template: 'oshas',
    courses: [
      'Level 3 Award in Environmental Management',
      'Environmental Sustainability Management',
      'Level 2 Award in Environmental Management',
      'Advanced Diploma in Environmental Engineering',
      'Level 4 Award in Environmental Management',
      'Environmental Impact Assessment (EIA)',
      'Environmental Specialist',
    ],
  },
  {
    group: 'Lean Six Sigma',
    template: 'oshas',
    courses: [
      'Lean Six Sigma Yellow Belt',
      'Lean Six Sigma Green Belt',
      'Lean Six Sigma Black Belt',
      'Lean Six Sigma Master Belt',
      'Lean Six Sigma White Belt',
    ],
  },
  {
    group: 'Train the Trainer',
    template: 'oshas',
    courses: [
      '70-Hour Train-the-Trainer (Oil & Gas Safety)',
      'Fire Safety (Train the Trainer)',
      'Defensive Driving (Train the Trainer)',
      'Hazardous Chemical Safety - Train the Trainer',
      'Right of Way (Train The Trainer)',
      'Train the Trainer (OHS)',
      'Scaffolding (Train the Trainer)',
      'Work at Height - Train The Trainer',
      'Excavation & Trenching – Train the Trainer',
      'Hydrogen Sulfide Safety – Train the Trainer',
      'Lifting & Rigging - Train the Trainer',
    ],
  },
  {
    group: 'Other Professional Qualifications',
    template: 'oshas',
    courses: [
      'Level 2 Award in Hotel Management',
      'Confined Space Safety',
      'Level 3 Award in Risk assessment',
      'Permit to Work system',
      'Accident & Incident Investigation',
      'Emergency Life Support (ELS)',
      'Advanced Project Management',
      'Basic Life Support (BLS)',
      'General Electrical Safety',
      'Advanced Diploma in Occupational Health, Safety & Environment',
      'Level 3 Award in Quality Control',
      'Managing Safely',
      'Level 2 Award in Health and Safety at Work Place',
      'Level 3 Award in Occupational Health & Safety',
      'Level 2 Award in Working at Height',
      'Diploma in Hotel & Hospitality Management',
      'Level 3 Award in Crowd Safety',
      'Certified Safety Officer',
      'Hazard Identification & Risk Assessment',
      'Mine Risk Education (MRE)',
      'Forklift Safety Specialist',
      'Level 2 Award in Risk Assessment',
      'Work Permit Receiver',
      'Level 2 Award in Scaffolding Safety',
      'Personal Protective Equipment (PPE)',
      'Certified Health & Safety Manager (CHSM)',
      'Behavior Based Safety',
      'Certified Quality Assurance and Quality Control Inspector',
      'Certified Environmental Safety and Health Manager (CESHM)',
      'Lockout Tagout Specialist',
    ],
  },
  {
    group: 'OSHAS Membership',
    template: 'oshas',
    courses: [
      'Chartered Member (CM-OSHAS)',
    ],
  },
];

/* flat list (dropdown ke liye) + group headings (optgroup ke liye) */
const FLAT = GROUPS.flatMap(g => g.courses.map(course => ({ course, group: g.group, template: g.template })));

const courseNames = () => FLAT.map(c => c.course);

const findCourse = (name) => {
  const n = String(name || '').trim().toLowerCase();
  return FLAT.find(c => c.course.toLowerCase() === n) || null;
};

/** Course -> certificate template. Unknown course = naya OSHAS design. */
function templateFor(name) {
  const hit = findCourse(name);
  return hit ? hit.template : 'oshas';
}

/** Grouped view for the signup dropdown: [{ group, courses: [...] }] */
const grouped = () => GROUPS.map(g => ({ group: g.group, template: g.template, courses: g.courses.slice() }));

/* Ek hi helper: course ka design bucket. 'firstaid' = pehle 7 courses, 'other' = baqi. */
function groupKeyFor(name) {
  const key = String(name || '').trim().toLowerCase();
  const hit = FLAT.find(x => x.course.toLowerCase() === key);
  const group = hit ? hit.group : '';
  return /first\s*aid/i.test(group) ? 'firstaid' : 'other';
}
const groupNameFor = (name) => {
  const key = String(name || '').trim().toLowerCase();
  const hit = FLAT.find(x => x.course.toLowerCase() === key);
  return hit ? hit.group : '';
};
/** Courses a given bucket may see — server side filter bhi isi se chalta hai. */
function forGroup(bucket) {
  const want = /^firstaid$/i.test(bucket) ? 'firstaid' : (/^other$/i.test(bucket) ? 'other' : '');
  const list = GROUPS.filter(g => !want || (/first\s*aid/i.test(g.group) ? 'firstaid' : 'other') === want);
  return list.map(g => ({ group: g.group, template: g.template, courses: g.courses.slice() }));
}

module.exports = { GROUPS, FLAT, courseNames, grouped, findCourse, templateFor, groupKeyFor, groupNameFor, forGroup };


/* Ek hi shared helper: course -> 'firstaid' | 'other' (admin + student dono use karte hain). */
function getCourseGroup(courseOrId) {
  return groupKeyFor(courseOrId) === 'firstaid' ? 'firstaid' : 'other';
}
module.exports.getCourseGroup = getCourseGroup;
module.exports.getCourseGroupTemplate = (c) => (getCourseGroup(c) === 'firstaid' ? 'osheq' : 'oshas');
