CREATE TABLE login_attempt_buckets (
  bucket_type ENUM('account_source', 'source') NOT NULL,
  identity_hash BINARY(32) NOT NULL,
  source_hash BINARY(32) NOT NULL,
  attempt_count SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  window_started_at_ms BIGINT UNSIGNED NOT NULL,
  locked_until_ms BIGINT UNSIGNED NULL,
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)
    ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (bucket_type, identity_hash, source_hash),
  KEY idx_login_attempt_buckets_expiry (locked_until_ms, window_started_at_ms),
  CONSTRAINT chk_login_attempt_buckets_attempts CHECK (attempt_count >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;