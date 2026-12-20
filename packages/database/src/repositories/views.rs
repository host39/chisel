use chisel_core::{DomainError, DomainResult};
use uuid::Uuid;

use crate::repositories::SqlxProjects;

#[derive(sqlx::FromRow)]
pub struct RoomView {
    pub provider: String,
    pub requested_model: String,
    pub served_model: Option<String>,
    pub content: Vec<u8>,
}

impl SqlxProjects {
    pub async fn room_view(
        &self,
        option: Uuid,
        room: i32,
        side: &str,
    ) -> DomainResult<Option<RoomView>> {
        sqlx::query_as::<_, RoomView>(
            "SELECT v.provider,v.requested_model,v.served_model,v.content FROM room_views v
             JOIN design_options d ON d.id=v.option_id JOIN projects p ON p.id=d.project_id
             WHERE p.owner_id IS NOT DISTINCT FROM $1 AND d.id=$2 AND v.room=$3 AND v.side=$4",
        )
        .bind(self.owner)
        .bind(option)
        .bind(room)
        .bind(side)
        .fetch_optional(&self.pool)
        .await
        .map_err(|e| DomainError::internal("database.room_views.read.failed", e))
    }

    /// Keep a camera immutable even when separate API instances finish the same job.
    pub async fn save_room_view(
        &self,
        option: Uuid,
        room: i32,
        side: &str,
        view: RoomView,
    ) -> DomainResult<RoomView> {
        let result=sqlx::query(
            "INSERT INTO room_views(option_id,room,side,provider,requested_model,served_model,content)
             SELECT d.id,$3,$4,$5,$6,$7,$8 FROM design_options d JOIN projects p ON p.id=d.project_id
             WHERE p.owner_id IS NOT DISTINCT FROM $1 AND d.id=$2 ON CONFLICT DO NOTHING"
        ).bind(self.owner).bind(option).bind(room).bind(side)
        .bind(&view.provider).bind(&view.requested_model).bind(&view.served_model).bind(&view.content)
        .execute(&self.pool).await.map_err(|e|DomainError::internal("database.room_views.save.failed",e))?;
        if result.rows_affected() == 1 {
            return Ok(view);
        }
        self.room_view(option, room, side)
            .await?
            .ok_or_else(|| DomainError::not_found("Option", option.to_string()))
    }
}
