use serde::{Deserialize, Serialize};

#[derive(Debug, Serialize)]
pub struct LocalAiResponse {
    pub status: u16,
    pub status_text: String,
    pub body: String,
}

#[derive(Debug, Deserialize)]
pub struct GeneratedWorkspace {
    pub id: String,
    pub title: String,
    pub root_domain: String,
    pub layout_mode: String,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Deserialize)]
pub struct GeneratedNode {
    pub id: String,
    pub workspace_id: String,
    pub title: String,
    pub summary_hint: String,
    pub status: String,
    pub mastery_score: f64,
    pub in_degree_unmastered: i64,
    pub layer_index: i64,
    pub pos_x: f64,
    pub pos_y: f64,
    pub is_hydrated: i64,
    pub lesson_markdown: Option<String>,
    pub mermaid_diagram: Option<String>,
    pub source_citations: Option<String>,
    pub updated_at: i64,
}

#[derive(Debug, Deserialize)]
pub struct GeneratedEdge {
    pub workspace_id: String,
    pub source_id: String,
    pub target_id: String,
}

#[derive(Debug, Deserialize)]
pub struct CurriculumTreeRecord {
    pub id: String,
    pub title: String,
    pub layout_mode: String,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Deserialize)]
pub struct CurriculumTreeNodeRecord {
    pub id: String,
    pub tree_id: String,
    pub workspace_id: Option<String>,
    pub title: String,
    pub summary_hint: String,
    pub group_title: String,
    pub layer_index: i64,
    pub pos_x: f64,
    pub pos_y: f64,
}

#[derive(Debug, Deserialize)]
pub struct CurriculumTreeEdgeRecord {
    pub tree_id: String,
    pub source_id: String,
    pub target_id: String,
}
