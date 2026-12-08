CREATE TABLE ai_model_checks (
  model TEXT NOT NULL,
  purpose TEXT NOT NULL CHECK (purpose IN ('generation', 'review')),
  version TEXT NOT NULL,
  passed_at INTEGER NOT NULL,
  PRIMARY KEY (model, purpose, version)
);
