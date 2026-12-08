CREATE TABLE ai_model_check_schedule (
  model TEXT NOT NULL,
  purpose TEXT NOT NULL CHECK (purpose IN ('generation', 'review')),
  version TEXT NOT NULL,
  next_check_at INTEGER NOT NULL,
  PRIMARY KEY (model, purpose, version)
);
