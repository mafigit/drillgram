//! Module 0 of the C4 course, how it works (`modules/m00.ts`).

use serde_json::json;

use super::bike_share::{example, spec};
use super::example::BoxKey;
use super::lesson::part;
use super::m01::sketch_box;
use crate::tutorial::checks::{described, looking, no};
use crate::tutorial::course::{Way, Written, work};
use crate::tutorial::matching::ObjectMatch;
use crate::tutorial::plan::{said, solution};

pub(super) fn steps() -> Vec<Written> {
    vec![
        work("course-hints")
            .check(
                "hints-open",
                looking(|look| {
                    if look.nav.panel.as_deref() == Some("hints") {
                        return Ok(None);
                    }
                    no("The hints are not open yet: Show me lights the button that opens them")
                }),
            )
            .solve(solution(|_| Ok(())))
            .nav(|_| Ok(Way::panel("hints"))),
        work("course-describe")
            .check(
                "rider-described",
                described(|| {
                    let names = example().names.get(&BoxKey::Rider).cloned();
                    ObjectMatch::kind("person").named(&names.unwrap_or_default())
                }),
            )
            // The hints the step before opened stay open: the text reads the first one (#62).
            .nav(|_| Ok(Way::panel("hints")))
            .solve(part(|plan| {
                let Some(rider) = sketch_box(&plan.state, BoxKey::Rider) else {
                    return Ok(());
                };
                if said(rider.description.as_ref()) {
                    return Ok(());
                }
                let change = json!({
                    "type": "objectEdited", "object": rider.id, "name": rider.name,
                    "details": { "description": spec(BoxKey::Rider).description },
                });
                plan.act(change)
            })),
    ]
}
