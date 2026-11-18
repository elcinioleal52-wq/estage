import courses from "./courses/index.js";
import trainers from "./trainers/index.js";
import students from "./students/index.js";
import classes from "./classes/index.js";
import enrollments from "./enrollments/index.js";
import trainerAssignments from "./trainer-assignments/index.js";
import lessons from "./lessons/index.js";
import attendance from "./attendance/index.js";
import assessments from "./assessments/index.js";
import results from "./results/index.js";

export const resourceModules = [
  { path: "courses", definition: courses },
  { path: "trainers", definition: trainers },
  { path: "students", definition: students },
  { path: "classes", definition: classes },
  { path: "enrollments", definition: enrollments },
  { path: "trainer-assignments", definition: trainerAssignments },
  { path: "lessons", definition: lessons },
  { path: "attendance", definition: attendance },
  { path: "assessments", definition: assessments },
  { path: "results", definition: results },
];
