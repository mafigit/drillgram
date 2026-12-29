//! SysML v2's views written as text (`exportViews.ts`, SysML 8/10): `view v : T { expose a; … render r; }` in the
//! box that owns it, else at the top, an `expose` for each box on it, the views inside it in its body.

use super::words::{doc, text, texts};
use super::{Owner, Writer};
use crate::sysml::sysml_name;
use crate::sysml_views::written;

impl<'d> Writer<'d> {
    /// `viewMembers`: the views a box owns, or those at the top of the text.
    pub(super) fn views_in(&self, owner: Owner) -> Vec<String> {
        let views = self.diagram.views.iter().enumerate();
        let node = |id: &str| self.names.tree.nodes.get(id).copied();
        let here =
            views.filter(|(_, view)| view.within.is_none() && view.owner.and_then(node) == owner);
        self.view_texts(&here.map(|(at, _)| at).collect::<Vec<_>>(), owner)
    }

    /// `viewText`: a view as its fresh text writes it, in its owner, with the views inside it.
    pub(super) fn view_text(&self, at: usize, owner: Owner) -> String {
        self.view_texts(&[at], owner).pop().unwrap_or_default()
    }

    fn view_texts(&self, wanted: &[usize], owner: Owner) -> Vec<String> {
        let views = &self.diagram.views;
        let node = |id: &str| self.names.tree.nodes.get(id).copied();
        // Those inside a view are in its body: each comes after the one it stands in.
        let mut is_here = vec![false; views.len()];
        for (at, view) in views.iter().enumerate() {
            is_here[at] = wanted.contains(&at) || view.within.is_some_and(|around| is_here[around]);
        }
        let mut inside: Vec<Vec<String>> = vec![Vec::new(); views.len()];
        let mut own = Vec::new();
        for (at, view) in views.iter().enumerate().rev() {
            if !is_here[at] {
                continue;
            }
            let sysml = view.view.sysml.as_ref();
            let exposes = view.exposes.iter().filter_map(|id| node(id));
            let [render, typed] = written(sysml, view.view.notation.as_deref());
            let mut body: Vec<String> = Vec::new();
            body.extend(text(sysml, "doc").map(|said| doc(said).join("\n")));
            body.extend(texts(sysml, "aliases").map(|alias| format!("alias {alias};")));
            body.extend(exposes.map(|box_| format!("expose {};", self.name_in(owner, box_))));
            body.extend(texts(sysml, "filters").map(|filter| format!("filter {filter};")));
            body.extend(texts(sysml, "viewpoints").map(str::to_string));
            body.extend(render.map(|render| format!("render {render};")));
            body.extend(texts(sysml, "unmapped").map(str::to_string));
            body.extend(std::mem::take(&mut inside[at]).into_iter().rev());
            let is_definition = text(sysml, "metaclass") == Some("ViewDefinition");
            // A view is typed by its type, a view def specializes it.
            let (keyword, sign) = if is_definition {
                ("view def", ":>")
            } else {
                ("view", ":")
            };
            let typed = typed.map_or(String::new(), |typed| format!(" {sign} {typed}"));
            let header = format!("{keyword} {}{typed}", sysml_name(view.name));
            let said = view_with(&header, &body);
            match view.within {
                Some(around) if !wanted.contains(&at) => inside[around].push(said),
                _ => own.push(said),
            }
        }
        own.reverse();
        own
    }
}

fn view_with(header: &str, body: &[String]) -> String {
    if body.is_empty() {
        return format!("{header};");
    }
    let lines = body.iter().flat_map(|text| text.split('\n'));
    let deeper = |line: &str| match line {
        "" => String::new(),
        _ => format!("    {line}"),
    };
    let lines: Vec<String> = lines.map(deeper).collect();
    format!("{header} {{\n{}\n}}", lines.join("\n"))
}
