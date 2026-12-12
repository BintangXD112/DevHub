use chrono::{DateTime, Utc};
use serde::Serialize;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SignalKind {
    Commit,
    PullRequest,
    Issue,
    SuccessfulDeployment,
    FailedDeployment,
    Note,
    Snippet,
}

#[derive(Debug, Clone, Copy)]
pub struct Signal {
    pub kind: SignalKind,
    pub at: DateTime<Utc>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub enum ActivityClass {
    #[serde(rename = "VERY_ACTIVE")]
    VeryActive,
    #[serde(rename = "ACTIVE")]
    Active,
    #[serde(rename = "IDLE")]
    Idle,
    #[serde(rename = "DORMANT")]
    Dormant,
}

#[derive(Debug, Clone, Copy, Serialize)]
pub struct ActivityScore {
    pub score: u8,
    pub classification: ActivityClass,
}

pub fn score_activity(signals: &[Signal], now: DateTime<Utc>) -> ActivityScore {
    let mut score = 0.0_f64;
    for signal in signals {
        let weight = match signal.kind {
            SignalKind::Commit => 22.0,
            SignalKind::PullRequest => 14.0,
            SignalKind::Issue => 8.0,
            SignalKind::SuccessfulDeployment => 16.0,
            SignalKind::FailedDeployment => 12.0,
            SignalKind::Note => 4.0,
            SignalKind::Snippet => 3.0,
        };
        let age_days = (now - signal.at).num_seconds().max(0) as f64 / 86_400.0;
        score += weight * 0.5_f64.powf(age_days / 14.0);
    }
    let score = score.clamp(0.0, 100.0).round() as u8;
    let classification = if score >= 70 {
        ActivityClass::VeryActive
    } else if score >= 35 {
        ActivityClass::Active
    } else if score >= 10 {
        ActivityClass::Idle
    } else {
        ActivityClass::Dormant
    };
    ActivityScore {
        score,
        classification,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::Duration;

    #[test]
    fn recent_commits_score_higher_than_old_commits() {
        let now = Utc::now();
        let fresh = score_activity(
            &[Signal {
                kind: SignalKind::Commit,
                at: now,
            }],
            now,
        );
        let stale = score_activity(
            &[Signal {
                kind: SignalKind::Commit,
                at: now - Duration::days(56),
            }],
            now,
        );
        assert!(fresh.score > stale.score);
        assert_eq!(fresh.score, 22);
        assert_eq!(stale.score, 1);
    }

    #[test]
    fn activity_classification_uses_documented_bands() {
        let now = Utc::now();
        let signals = (0..4)
            .map(|_| Signal {
                kind: SignalKind::Commit,
                at: now,
            })
            .collect::<Vec<_>>();
        assert_eq!(
            score_activity(&signals, now).classification,
            ActivityClass::VeryActive
        );
        assert_eq!(
            score_activity(&[], now).classification,
            ActivityClass::Dormant
        );
    }

    #[test]
    fn future_timestamps_do_not_inflate_activity() {
        let now = Utc::now();
        let score = score_activity(
            &[Signal {
                kind: SignalKind::Commit,
                at: now + Duration::days(30),
            }],
            now,
        );
        assert_eq!(score.score, 22);
    }
}
