//! Quizzes (`tutorial/quiz.ts`): every answer is graded part by part.

use std::collections::{HashMap, HashSet};

use serde::Deserialize;
use serde_json::{Value, json};

use crate::event::Applied;
use crate::model::Workspace;

/// An option, a card or an item, as the course file has it.
#[derive(Clone, Debug, Deserialize)]
pub(crate) struct QuizOption {
    pub id: String,
    pub text: String,
    pub why: String,
    /// Whether it is a right one (`choose`).
    #[serde(default)]
    pub right: bool,
    /// The group it belongs in (`sort`).
    #[serde(default)]
    pub group: String,
}

#[derive(Clone, Debug, Deserialize)]
pub(crate) struct QuizGroup {
    pub id: String,
    pub name: String,
}

/// `Quiz`, but for the functions of a pick (`Pick`).
#[derive(Clone, Debug, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub(crate) enum Quiz {
    Choose {
        question: String,
        options: Vec<QuizOption>,
    },
    Sort {
        question: String,
        groups: Vec<QuizGroup>,
        cards: Vec<QuizOption>,
    },
    Order {
        question: String,
        items: Vec<QuizOption>,
    },
    Pick {
        question: String,
    },
}

/// `right` of a pick: the boxes to pick, by their ids.
type RightBoxes = Box<dyn Fn(&Workspace) -> Applied<Vec<String>>>;
/// `why` of a pick: what is said of a box picked.
type WhyBox = Box<dyn Fn(&Workspace, &str) -> Applied<String>>;

/// What a pick works out from the model.
pub(crate) struct Pick {
    pub right: RightBoxes,
    pub why: WhyBox,
}

/// `QuizAnswer`: what the learner answered, as the client kept it.
#[derive(Clone, Debug, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub(crate) enum Answer {
    Choose { chosen: Vec<String> },
    Sort { groups: HashMap<String, String> },
    Order { order: Vec<String> },
    Pick { picked: Vec<String> },
}

/// A part of an answer graded.
#[derive(Clone, Debug, PartialEq, serde::Serialize)]
pub(crate) struct Said {
    pub id: String,
    pub right: bool,
    pub why: String,
}

/// `QuizResult`.
#[derive(Clone, Debug, Default, PartialEq, serde::Serialize)]
pub(crate) struct Graded {
    pub right: bool,
    pub said: Vec<Said>,
    /// How many right parts the answer does not give yet (a choice's, a pick's).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub missed: Option<usize>,
}

/// `[...new Set(all)]`.
fn unique(all: &[String]) -> Vec<&String> {
    let mut seen = HashSet::new();
    all.iter().filter(|one| seen.insert(*one)).collect()
}

/// `gradeQuiz`: an answer graded: right only when it is all right, with what each part of it says.
/// An answer of another kind of quiz is wrong and says nothing.
pub(crate) fn grade(
    quiz: &Quiz,
    pick: Option<&Pick>,
    answer: &Answer,
    ws: &Workspace,
) -> Applied<Graded> {
    let said = |one: &QuizOption, right: bool| Said {
        id: one.id.clone(),
        right,
        why: one.why.clone(),
    };
    Ok(match (quiz, answer) {
        (Quiz::Choose { options, .. }, Answer::Choose { chosen }) => {
            let chosen: HashSet<&String> = chosen.iter().collect();
            let is_chosen = |one: &&QuizOption| chosen.contains(&one.id);
            Graded {
                right: !chosen.is_empty() && options.iter().all(|o| o.right == is_chosen(&o)),
                said: options
                    .iter()
                    .filter(is_chosen)
                    .map(|o| said(o, o.right))
                    .collect(),
                missed: Some(options.iter().filter(|o| o.right && !is_chosen(o)).count()),
            }
        }
        (Quiz::Sort { cards, .. }, Answer::Sort { groups }) => {
            let said: Vec<Said> = cards
                .iter()
                .map(|card| said(card, groups.get(&card.id) == Some(&card.group)))
                .collect();
            Graded {
                right: said.iter().all(|one| one.right),
                said,
                missed: None,
            }
        }
        (Quiz::Order { items, .. }, Answer::Order { order }) => {
            let said: Vec<Said> = order
                .iter()
                .enumerate()
                .filter_map(|(at, id)| {
                    let found = items.iter().rposition(|item| item.id == *id)?;
                    Some(said(&items[found], found == at))
                })
                .collect();
            Graded {
                right: said.len() == items.len() && said.iter().all(|one| one.right),
                said,
                missed: None,
            }
        }
        (Quiz::Pick { .. }, Answer::Pick { picked }) => {
            let Some(pick) = pick else {
                return Err(crate::boxes::unported("a pick the core has no answer to"));
            };
            let right = (pick.right)(ws)?;
            let right: HashSet<&String> = right.iter().collect();
            let picked = unique(picked);
            let mut said = Vec::new();
            for id in &picked {
                said.push(Said {
                    id: (*id).clone(),
                    right: right.contains(*id),
                    why: (pick.why)(ws, id)?,
                });
            }
            let found = said.iter().filter(|one| one.right).count();
            Graded {
                right: !picked.is_empty() && picked.len() == right.len() && found == picked.len(),
                said,
                missed: Some(right.len() - found),
            }
        }
        _ => Graded::default(),
    })
}

/// `outOfOrder` (apps/web tutorials/shuffle.ts): an order quiz out of order, the same way each
/// time, so that the order says no answer.
pub(crate) fn out_of_order(items: &[QuizOption]) -> Vec<&QuizOption> {
    let weight = |item: &QuizOption| {
        // Letters by their characters, their weight by the first UTF-16 unit of each.
        let letters = item.id.chars().enumerate();
        letters.fold(17u64, |sum, (at, letter)| {
            let unit = u64::from(letter.encode_utf16(&mut [0; 2])[0]);
            (sum * 31 + unit * (at as u64 + 7)) % 9973
        })
    };
    let mut mixed: Vec<&QuizOption> = items.iter().collect();
    mixed.sort_by_key(|item| weight(item));
    let as_given = mixed.iter().zip(items).all(|(a, b)| a.id == b.id);
    if mixed.len() > 1 && as_given {
        mixed.rotate_left(1);
    }
    mixed
}

/// `quizForAgent`: a quiz as the learner sees it before answering: its question and what there is
/// to choose, never which is right or why.
pub(crate) fn asked(quiz: &Quiz) -> Value {
    let shown = |one: &QuizOption| json!({ "id": one.id, "text": one.text });
    match quiz {
        Quiz::Choose { question, options } => {
            json!({ "type": "choose", "question": question, "options": options.iter().map(shown).collect::<Vec<_>>() })
        }
        Quiz::Sort {
            question,
            groups,
            cards,
        } => {
            let groups: Vec<Value> = groups
                .iter()
                .map(|g| json!({ "id": g.id, "name": g.name }))
                .collect();
            json!({ "type": "sort", "question": question, "groups": groups, "cards": cards.iter().map(shown).collect::<Vec<_>>() })
        }
        Quiz::Order { question, items } => {
            let items: Vec<Value> = out_of_order(items).into_iter().map(shown).collect();
            json!({ "type": "order", "question": question, "items": items })
        }
        Quiz::Pick { question } => json!({ "type": "pick", "question": question }),
    }
}

/// `quizStatus`: a quiz as an agent coaching the learner reads it (#57): what the learner sees,
/// whether a choice takes one answer or several, whether it was answered and right, and what
/// helps coach without giving the answer.
pub(crate) fn status(quiz: &Quiz, graded: Option<&Graded>) -> Value {
    let mut said = asked(quiz);
    if let Quiz::Choose { options, .. } = quiz {
        let several = options.iter().filter(|o| o.right).count() > 1;
        said["answers"] = json!(if several { "several" } else { "one" });
    }
    said["answered"] = json!(graded.is_some());
    let Some(graded) = graded else {
        return said;
    };
    said["right"] = json!(graded.right);
    if !graded.right && matches!(quiz, Quiz::Sort { .. }) {
        let wrong = graded.said.iter().filter(|part| !part.right);
        said["misplaced"] = json!(wrong.map(|part| &part.id).collect::<Vec<_>>());
    }
    if matches!(quiz, Quiz::Pick { .. }) {
        let found = graded.said.iter().filter(|part| part.right).count();
        said["found"] = json!(found);
        said["of"] = json!(found + graded.missed.unwrap_or(0));
    }
    said
}

#[cfg(test)]
mod tests {
    use super::*;

    fn graded(quiz: Value, pick: Option<&Pick>, answer: Value) -> Value {
        let quiz: Quiz = serde_json::from_value(quiz).expect("a quiz");
        let answer: Answer = serde_json::from_value(answer).expect("an answer");
        let graded = grade(&quiz, pick, &answer, &Workspace::empty());
        json!(graded.expect("an answer the core grades"))
    }

    // What no quiz of a course has: the reference's courses are held to a right option each.
    #[test]
    fn a_choice_without_a_right_option_is_not_right_with_nothing_chosen() {
        let quiz = json!({
            "type": "choose", "question": "?",
            "options": [{ "id": "a", "text": "A", "why": "No.", "right": false }],
        });
        let none = graded(quiz, None, json!({ "type": "choose", "chosen": [] }));
        assert_eq!(none, json!({ "right": false, "said": [], "missed": 0 }));
    }

    #[test]
    fn a_pick_of_two_boxes_is_right_with_both_alone() {
        let pick = Pick {
            right: Box::new(|_| Ok(vec!["a".into(), "b".into()])),
            why: Box::new(|_, id| Ok(format!("{id}, because"))),
        };
        let of = |picked: &[&str]| {
            let quiz = json!({ "type": "pick", "question": "?" });
            let answer = json!({ "type": "pick", "picked": picked });
            let graded = graded(quiz, Some(&pick), answer);
            (graded["right"].clone(), graded["missed"].clone())
        };
        assert_eq!(of(&["a"]), (json!(false), json!(1)));
        assert_eq!(of(&["b", "a", "b"]), (json!(true), json!(0)));
        assert_eq!(of(&["a", "b", "c"]), (json!(false), json!(0)));
        assert_eq!(of(&[]), (json!(false), json!(2)));
    }

    // Ids whose weights are in the order they are given in, which the quizzes of the courses have
    // not: `outOfOrder(['a', 'b', 'c'])` is `['b', 'c', 'a']`.
    #[test]
    fn items_that_fall_in_their_own_order_are_moved_by_one() {
        let items = |ids: &[&str]| -> Vec<QuizOption> {
            let one = |id: &&str| QuizOption {
                id: (*id).into(),
                text: String::new(),
                why: String::new(),
                right: false,
                group: String::new(),
            };
            ids.iter().map(one).collect()
        };
        let shown = |ids: &[&str]| -> Vec<String> {
            let items = items(ids);
            out_of_order(&items).iter().map(|o| o.id.clone()).collect()
        };
        assert_eq!(shown(&["a", "b", "c"]), ["b", "c", "a"]);
        assert_eq!(shown(&["b", "a"]), ["a", "b"]);
        assert_eq!(shown(&["a"]), ["a"]);
    }
}
