//! How far a learner is in a course (`tutorial/progress.ts`). Do and fix steps are their checks;
//! what the checks cannot see (a step read, a quiz answered, the faults of a fix step put in
//! place) the client keeps, in the bookmark of the course.

use super::checks::{Look, Test, Verdict};
use super::course::{Place, Step, StepKind, Tutorial};
use super::quiz::{Answer, grade};
use crate::event::Applied;

/// What a bookmark says of the steps of its course (`TutorialProgress`).
pub(crate) trait Progress {
    fn finished(&self, step: &str) -> bool;
    fn seeded(&self, step: &str) -> bool;
    /// The last answer to a quiz.
    fn answer(&self, step: &str) -> Applied<Option<Answer>>;
}

/// `ProgressContext`: what deciding whether a step is done needs.
pub(crate) struct Now<'a> {
    pub look: &'a Look<'a>,
    pub progress: &'a dyn Progress,
    /// The part of the course whose workspace is open: its steps are checked on the workspace,
    /// those of another part count by what was kept only (#57).
    pub part: usize,
}

/// A check as the learner sees it (`CheckStatus`).
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct CheckStatus {
    pub id: String,
    pub says: String,
    pub action: bool,
    /// Why it fails; none: it passes.
    pub why: Option<String>,
}

impl CheckStatus {
    pub(crate) fn pass(&self) -> bool {
        self.why.is_none()
    }
}

/// `runChecks`: every check of a step, run. `actions`: what was done since the step began.
///
/// The reference's checks may throw, which fails them with why (`This check could not run: …`):
/// none of the courses' do on a workspace the model lets in, and where the core cannot follow one
/// it says so.
pub(crate) fn run_checks(
    step: &Step,
    look: &Look,
    actions: &[serde_json::Value],
) -> Applied<Vec<CheckStatus>> {
    step.checks()
        .map(|check| {
            let (action, why): (bool, Verdict) = match check.test {
                Test::State(test) => (false, test(look)),
                Test::Action(test) => (true, test(actions, look.ws)),
            };
            Ok(CheckStatus {
                id: check.id.to_string(),
                says: check.says.to_string(),
                action,
                why: why?,
            })
        })
        .collect()
}

impl Tutorial {
    /// `stepDoneIn`: whether a step of a module is done, checked on the workspace only in the part
    /// of the course that is open.
    pub(crate) fn step_done(&self, module: usize, step: &Step, now: &Now) -> Applied<bool> {
        let live = self.part_start(module) == now.part;
        let finished = now.progress.finished(&step.id);
        match step.kind {
            StepKind::Read => Ok(finished),
            StepKind::Quiz => {
                let right = match (&step.quiz, now.progress.answer(&step.id)?) {
                    (Some(quiz), Some(answer)) => {
                        grade(quiz, step.pick(), &answer, now.look.ws)?.right
                    }
                    _ => false,
                };
                Ok(right || (!live && finished))
            }
            StepKind::Fix | StepKind::Do => {
                if finished {
                    return Ok(true);
                }
                if step.kind == StepKind::Fix && !now.progress.seeded(&step.id) {
                    return Ok(false);
                }
                // A step with a check of what was done is not done by the workspace alone.
                if !live || step.checks().any(|c| matches!(c.test, Test::Action(_))) {
                    return Ok(false);
                }
                for check in step.checks() {
                    if let Test::State(test) = check.test
                        && test(now.look)?.is_some()
                    {
                        return Ok(false);
                    }
                }
                Ok(true)
            }
        }
    }

    /// Which steps are done, by their module.
    pub(crate) fn steps_done(&self, now: &Now) -> Applied<Vec<Vec<bool>>> {
        let modules = self.modules.iter().enumerate();
        modules
            .map(|(at, module)| {
                let steps = module.steps.iter();
                steps.map(|step| self.step_done(at, step, now)).collect()
            })
            .collect()
    }

    /// The steps of the open part that are done and not kept as finished (`keptPart`); of one read that says nothing.
    #[cfg(feature = "full")]
    pub(crate) fn done_in_part(&self, now: &Now) -> Applied<Vec<&str>> {
        let modules = self.modules.iter().enumerate();
        let modules = modules.filter(|(at, _)| self.part_start(*at) == now.part);
        let steps = modules.flat_map(|(at, one)| one.steps.iter().map(move |step| (at, step)));
        let mut done = Vec::new();
        for (at, step) in steps {
            if step.kind != StepKind::Read
                && !now.progress.finished(&step.id)
                && self.step_done(at, step, now)?
            {
                done.push(step.id.as_str());
            }
        }
        Ok(done)
    }

    /// Whether every step of the course is done.
    pub(crate) fn all_done(&self, now: &Now) -> Applied<bool> {
        for (at, module) in self.modules.iter().enumerate() {
            for step in &module.steps {
                if !self.step_done(at, step, now)? {
                    return Ok(false);
                }
            }
        }
        Ok(true)
    }

    /// `firstUndone`: the first step of the course that is not done, from a module on.
    fn first_undone(&self, now: &Now, from: usize) -> Applied<Option<Place>> {
        for (module, one) in self.modules.iter().enumerate().skip(from) {
            for (index, step) in one.steps.iter().enumerate() {
                if !self.step_done(module, step, now)? {
                    return Ok(Some(Place { module, index }));
                }
            }
        }
        Ok(None)
    }

    /// `resumeAt`: where the course opens again: the first step not done at or after the module
    /// jumped to last (`loaded`), or the one the step open last is in, when that is before it;
    /// only in the part of the course that module is in, and at its last step when all is done.
    pub(crate) fn resume_at(&self, now: &Now, loaded: usize, step: Option<&str>) -> Applied<Place> {
        let part = self.part_start(loaded);
        let open = step.and_then(|id| self.step_at(id)).map(|at| at.module);
        let from = part.max(loaded.min(open.unwrap_or(loaded)));
        let last = (part + 1..self.modules.len())
            .find(|&at| self.part_start(at) != part)
            .unwrap_or(self.modules.len())
            - 1;
        Ok(match self.first_undone(now, from)? {
            Some(at) if at.module <= last => at,
            _ => Place {
                module: last,
                index: self.modules[last].steps.len() - 1,
            },
        })
    }

    /// The steps `forgetFrom` forgets: those of a module and of the modules after it in its part.
    pub(crate) fn again_from(&self, module: usize) -> Vec<&str> {
        let part = self.part_start(module);
        let again = (module..self.modules.len()).filter(|&at| self.part_start(at) == part);
        again
            .flat_map(|at| self.modules[at].steps.iter().map(|step| step.id.as_str()))
            .collect()
    }
}
