use crate::{
    error::{Result, invalid},
    files::atomic_write,
    import,
};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashSet,
    fs,
    path::{Path, PathBuf},
};
use uuid::Uuid;
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct App {
    pub id: Uuid,
    pub revision: Uuid,
    pub name: String,
    pub icon: Option<String>,
}
#[derive(Clone, Default, Serialize, Deserialize)]
pub struct Catalogue {
    pub apps: Vec<App>,
    pub pinned: bool,
    #[serde(default)]
    pub pending_deletions: Vec<Uuid>,
}
pub struct Library {
    _lock: fs::File,
    pub root: PathBuf,
    pub catalogue: Catalogue,
}
impl Library {
    pub fn load(root: PathBuf) -> Result<Self> {
        fs::create_dir_all(root.join("apps"))?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(&root, fs::Permissions::from_mode(0o700))?;
        }
        let lock = fs::OpenOptions::new()
            .read(true)
            .write(true)
            .create(true)
            .truncate(false)
            .open(root.join("webdesk.lock"))?;
        lock.try_lock().map_err(|e| {
            invalid(format!(
                "Bibliothèque déjà ouverte ou verrou indisponible : {e}"
            ))
        })?;
        let catalogue = match fs::read(root.join("library.json")) {
            Ok(b) => serde_json::from_slice::<Catalogue>(&b)?,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Catalogue::default(),
            Err(e) => return Err(e.into()),
        };
        let mut ids = HashSet::new();
        for a in &catalogue.apps {
            if !ids.insert(a.id) {
                return Err(invalid("Catalogue : UUID dupliqué"));
            }
        }
        Ok(Self {
            root,
            catalogue,
            _lock: lock,
        })
    }
    fn commit(&mut self, next: Catalogue) -> Result<()> {
        atomic_write(
            &self.root.join("library.json"),
            &serde_json::to_vec_pretty(&next)?,
        )?;
        self.catalogue = next;
        Ok(())
    }
    pub fn app_root(&self, id: Uuid) -> PathBuf {
        self.root.join("apps").join(id.to_string())
    }
    pub fn get(&self, id: Uuid) -> Result<App> {
        self.catalogue
            .apps
            .iter()
            .find(|a| a.id == id)
            .cloned()
            .ok_or_else(|| invalid("Application inconnue"))
    }
    pub fn source(&self, a: &App) -> PathBuf {
        self.app_root(a.id)
            .join("revisions")
            .join(a.revision.to_string())
    }
    pub fn import(&mut self, folder: &Path, update: Option<Uuid>) -> Result<App> {
        let id = update.unwrap_or_else(Uuid::new_v4);
        if update.is_some() {
            self.get(id)?;
        }
        let revision = Uuid::new_v4();
        let root = self.app_root(id);
        fs::create_dir_all(root.join("revisions"))?;
        let staging = tempfile::tempdir_in(root.join("revisions"))?;
        import::copy_tree(folder, staging.path())?;
        let fallback = folder
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("Application");
        let (name, icon) = import::metadata(staging.path(), fallback)?;
        let app = App {
            id,
            revision,
            name,
            icon,
        };
        let dest = self.source(&app);
        fs::rename(staging.path(), &dest)?;
        fs::create_dir_all(root.join("data"))?;
        let mut next = self.catalogue.clone();
        let old = if let Some(i) = next.apps.iter().position(|a| a.id == id) {
            Some(std::mem::replace(&mut next.apps[i], app.clone()))
        } else {
            next.apps.push(app.clone());
            None
        };
        if let Err(e) = self.commit(next) {
            let _ = fs::remove_dir_all(dest);
            return Err(e);
        }
        if let Some(old) = old {
            let _ = fs::remove_dir_all(self.source(&old));
        }
        Ok(app)
    }
    pub fn reorder(&mut self, ids: Vec<Uuid>) -> Result<()> {
        if ids.len() != self.catalogue.apps.len()
            || ids.iter().copied().collect::<HashSet<_>>().len() != ids.len()
        {
            return Err(invalid("Ordre invalide"));
        }
        let mut next = self.catalogue.clone();
        next.apps = ids
            .into_iter()
            .map(|id| self.get(id))
            .collect::<Result<_>>()?;
        self.commit(next)
    }
    pub fn pin(&mut self, pinned: bool) -> Result<()> {
        let mut c = self.catalogue.clone();
        c.pinned = pinned;
        self.commit(c)
    }
    // Persist a tombstone first. A failed cleanup remains retryable after restart.
    pub fn mark_delete(&mut self, id: Uuid) -> Result<()> {
        self.get(id)?;
        let mut c = self.catalogue.clone();
        c.apps.retain(|a| a.id != id);
        c.pending_deletions.push(id);
        self.commit(c)
    }
    pub fn finish_delete(&mut self, id: Uuid) -> Result<()> {
        let p = self.app_root(id);
        if p.exists() {
            fs::remove_dir_all(p)?;
        }
        let mut c = self.catalogue.clone();
        c.pending_deletions.retain(|i| *i != id);
        self.commit(c)
    }
}
