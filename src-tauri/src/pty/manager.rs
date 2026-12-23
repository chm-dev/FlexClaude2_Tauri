//! The terminal registry (plan §2.3, §3.3).
//!
//! `create_terminal` is not atomic with respect to a concurrent
//! `close_terminal`, so an id is *reserved* with a `Starting` slot before the
//! spawn runs. Without that, every mount/unmount thrash would leak a shell.

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

use super::session::{Sinks, Terminal};

/// Shared sink holder: the Channels a terminal pushes into. Created by the
/// `create_terminal` that spawns, and reachable from the `Starting` slot so a
/// recreate that arrives mid-spawn can swap in its own Channels instead of
/// having them dropped (plan §3.3.1, HANDOFF "Known rough edges").
pub type SinksHolder = Arc<Mutex<Option<Sinks>>>;

enum Slot {
    /// Reserved by a `create_terminal` that has not finished spawning.
    Starting {
        generation: u64,
        close_on_start: AtomicBool,
        /// The same holder the in-flight `session::spawn` writes through.
        sinks: SinksHolder,
    },
    Ready {
        generation: u64,
        terminal: Arc<Terminal>,
    },
}

/// Result of [`Manager::reserve`].
pub enum Reserve {
    /// The slot was created; the caller must spawn and `install`.
    Reserved,
    /// A live terminal already owns the id; the caller swaps its sinks and
    /// must not spawn (`main.js:222-225`).
    Ready(Arc<Terminal>),
    /// A spawn is in flight; the caller swaps the sinks in the returned
    /// holder so the finished terminal streams to the new Channels.
    Starting(SinksHolder),
}

/// Cheap to clone (an `Arc`); the waiter thread holds a copy so it can remove
/// its own entry when the shell exits.
#[derive(Clone)]
pub struct Manager {
    inner: Arc<Inner>,
}

struct Inner {
    slots: Mutex<HashMap<String, Slot>>,
    generation: AtomicU64,
}

impl Manager {
    pub fn new() -> Self {
        Self {
            inner: Arc::new(Inner {
                slots: Mutex::new(HashMap::new()),
                generation: AtomicU64::new(0),
            }),
        }
    }

    /// Ids can be reused by the renderer, so every reservation is stamped with
    /// a generation and only the owner of that generation may act on a slot.
    pub fn next_generation(&self) -> u64 {
        self.inner.generation.fetch_add(1, Ordering::SeqCst) + 1
    }

    /// Reserves `id`, recording `sinks` so a concurrent recreate can reach the
    /// in-flight spawn's Channels.
    ///
    /// Returns [`Reserve::Reserved`] when the slot was created (the caller must
    /// spawn and `install`), or tells the caller an id is already owned so it
    /// can swap sinks instead of spawning again — which is what makes tab
    /// moves survivable (`main.js:222-225`, plan §3.3).
    pub fn reserve(&self, id: &str, generation: u64, sinks: SinksHolder) -> Reserve {
        let mut slots = self.inner.slots.lock().unwrap();
        match slots.get(id) {
            Some(Slot::Ready { terminal, .. }) => Reserve::Ready(Arc::clone(terminal)),
            Some(Slot::Starting { sinks, .. }) => Reserve::Starting(Arc::clone(sinks)),
            None => {
                slots.insert(
                    id.to_owned(),
                    Slot::Starting {
                        generation,
                        close_on_start: AtomicBool::new(false),
                        sinks,
                    },
                );
                Reserve::Reserved
            }
        }
    }

    pub fn ready(&self, id: &str) -> Option<Arc<Terminal>> {
        let slots = self.inner.slots.lock().unwrap();
        match slots.get(id) {
            Some(Slot::Ready { terminal, .. }) => Some(Arc::clone(terminal)),
            _ => None,
        }
    }

    /// Installs a spawned terminal.
    ///
    /// Returns the terminal to tear down if the reservation was closed (or
    /// replaced) while the spawn was in flight; `None` means it is live.
    pub fn install(
        &self,
        id: &str,
        generation: u64,
        terminal: Arc<Terminal>,
    ) -> Option<Arc<Terminal>> {
        let mut slots = self.inner.slots.lock().unwrap();

        let ours = matches!(
            slots.get(id),
            Some(Slot::Starting { generation: g, .. }) if *g == generation
        );

        if !ours {
            // Someone closed us, or a newer spawn owns the id now.
            return Some(terminal);
        }

        let close_on_start = match slots.get(id) {
            Some(Slot::Starting { close_on_start, .. }) => close_on_start.load(Ordering::SeqCst),
            _ => false,
        };

        if close_on_start {
            slots.remove(id);
            return Some(terminal);
        }

        slots.insert(
            id.to_owned(),
            Slot::Ready {
                generation,
                terminal: Arc::clone(&terminal),
            },
        );
        None
    }

    /// Removes the entry if it is still the one this generation created, and
    /// hands back the terminal so the caller can decide what to do with it.
    pub fn remove(&self, id: &str, generation: u64) -> Option<Arc<Terminal>> {
        let mut slots = self.inner.slots.lock().unwrap();
        let owned = matches!(
            slots.get(id),
            Some(Slot::Ready { generation: g, .. }) if *g == generation
        );
        if !owned {
            return None;
        }
        match slots.remove(id) {
            Some(Slot::Ready { terminal, .. }) => Some(terminal),
            _ => None,
        }
    }

    /// Closes a terminal, or marks an in-flight spawn to close as soon as it
    /// lands. Returns `false` if there was nothing to close.
    pub fn close(&self, id: &str) -> bool {
        let slot = {
            let mut slots = self.inner.slots.lock().unwrap();
            slots.remove(id)
        };

        match slot {
            Some(Slot::Ready { terminal, .. }) => {
                terminal.close();
                true
            }
            Some(Slot::Starting { close_on_start, .. }) => {
                close_on_start.store(true, Ordering::SeqCst);
                true
            }
            None => false,
        }
    }

    /// Teardown for window close and app exit (plan §2.4). Deliberately does
    /// not join the PTY threads: the process is going away and closing the
    /// ConPTY is what ends the shell.
    pub fn close_all(&self) {
        let slots = std::mem::take(&mut *self.inner.slots.lock().unwrap());
        for (_, slot) in slots {
            match slot {
                Slot::Ready { terminal, .. } => terminal.close(),
                Slot::Starting { close_on_start, .. } => {
                    close_on_start.store(true, Ordering::SeqCst);
                }
            }
        }
    }

    /// Restart retention (F24): snapshot every live terminal's current cwd,
    /// for the capture `lib.rs` runs before `close_all` tears the PTYs down.
    /// `None` cwd = the shell reported nothing yet (no hook, or before its
    /// first prompt); the caller skips those. `Starting` slots are in-flight
    /// spawns with no shell to ask, so they are skipped too.
    pub fn live_cwds(&self) -> Vec<(String, Option<String>)> {
        let slots = self.inner.slots.lock().unwrap();
        slots
            .iter()
            .filter_map(|(id, slot)| match slot {
                Slot::Ready { terminal, .. } => Some((id.clone(), terminal.cwd())),
                Slot::Starting { .. } => None,
            })
            .collect()
    }

    /// Number of live or in-flight terminals. Unused so far; kept because the
    /// M1 orphan check and later milestones want it.
    #[allow(dead_code)]
    pub fn len(&self) -> usize {
        self.inner.slots.lock().unwrap().len()
    }

    #[allow(dead_code)]
    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }
}

impl Default for Manager {
    fn default() -> Self {
        Self::new()
    }
}