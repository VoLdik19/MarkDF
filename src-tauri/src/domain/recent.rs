//! Ordered "recently opened" list with de-duplication and a size cap. Pure logic.

pub const MAX_RECENT: usize = 30;

fn same(a: &str, b: &str) -> bool {
    a.eq_ignore_ascii_case(b)
}

/// Returns a new list with `path` at the front, without duplicates, capped.
pub fn push(list: &[String], path: &str) -> Vec<String> {
    let mut out = Vec::with_capacity(list.len() + 1);
    out.push(path.to_string());
    out.extend(list.iter().filter(|p| !same(p, path)).cloned());
    out.truncate(MAX_RECENT);
    out
}

pub fn remove(list: &[String], path: &str) -> Vec<String> {
    list.iter().filter(|p| !same(p, path)).cloned().collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn push_moves_existing_to_front() {
        let l = vec!["a".to_string(), "b".to_string()];
        assert_eq!(push(&l, "B"), vec!["B", "a"]);
    }

    #[test]
    fn push_is_capped() {
        let mut l: Vec<String> = Vec::new();
        for i in 0..50 {
            l = push(&l, &format!("f{i}"));
        }
        assert_eq!(l.len(), MAX_RECENT);
        assert_eq!(l[0], "f49");
    }

    #[test]
    fn remove_drops_entry() {
        let l = vec!["a".to_string(), "b".to_string()];
        assert_eq!(remove(&l, "A"), vec!["b"]);
    }
}
