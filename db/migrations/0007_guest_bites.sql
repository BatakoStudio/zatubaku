CREATE TABLE guest_eats (
  guest_key TEXT NOT NULL,
  post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  PRIMARY KEY (guest_key, post_id)
);

CREATE INDEX guest_eats_post ON guest_eats(post_id);
CREATE INDEX eats_post ON eats(post_id);
