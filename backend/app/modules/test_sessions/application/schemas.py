"""Pydantic schemas for training sessions APIs."""

from __future__ import annotations

import uuid
from datetime import datetime
from decimal import Decimal
from typing import Any, Literal

from pydantic import BaseModel, Field, field_validator, model_validator

from app.modules.exercise_configuration.domain.types import Difficulty

SessionStatusValue = Literal["draft", "in_progress", "completed", "cancelled"]
SessionPlayerStatusValue = Literal["joined", "in_progress", "completed", "withdrawn"]
AttemptStatusValue = Literal["in_progress", "completed", "abandoned"]


class CognitiveTestResponse(BaseModel):
    id: uuid.UUID
    slug: str
    name: str
    description: str | None
    category: str
    is_active: bool

    model_config = {"from_attributes": True}


class SessionExerciseResponse(BaseModel):
    id: uuid.UUID
    cognitive_test_id: uuid.UUID
    display_order: int
    configuration: SessionExerciseConfigurationResponse | None = None
    cognitive_test: CognitiveTestResponse | None = None


class SessionExerciseConfigurationResponse(BaseModel):
    slug: str
    schema_version: int
    exercise_version: str
    scoring_version: str
    difficulty: Difficulty
    parameters: dict[str, Any] = Field(default_factory=dict)
    configuration_hash: str
    resolved_at: datetime | None = None

    model_config = {"extra": "ignore"}


class SessionParticipantProgress(BaseModel):
    completed_exercises: int = 0
    total_exercises: int = 0
    current_display_order: int | None = None


class SessionParticipantResponse(BaseModel):
    id: uuid.UUID
    player_id: uuid.UUID
    first_name: str | None = None
    last_name: str | None = None
    status: SessionPlayerStatusValue
    joined_at: datetime
    progress: SessionParticipantProgress | None = None


class SessionResponse(BaseModel):
    id: uuid.UUID
    title: str
    session_code: str | None = None
    status: SessionStatusValue
    team_id: uuid.UUID | None
    created_by: uuid.UUID
    created_at: datetime
    updated_at: datetime
    players: list[SessionParticipantResponse] = Field(default_factory=list)
    exercises: list[SessionExerciseResponse] = Field(default_factory=list)


class SessionListResponse(BaseModel):
    items: list[SessionResponse]
    total: int
    page: int
    page_size: int


class CreateSessionRequest(BaseModel):
    player_ids: list[uuid.UUID] = Field(min_length=1)
    exercise_ids: list[uuid.UUID] | None = Field(default=None, min_length=1)
    exercises: list[ConfiguredSessionExerciseRequest] | None = Field(default=None, min_length=1)
    team_id: uuid.UUID | None = None

    @field_validator("player_ids")
    @classmethod
    def unique_ids(cls, value: list[uuid.UUID]) -> list[uuid.UUID]:
        if len(value) != len(set(value)):
            raise ValueError("Duplicate ids are not allowed")
        return value

    @model_validator(mode="after")
    def validate_exercise_payload(self) -> CreateSessionRequest:
        _validate_exercise_payload(self.exercise_ids, self.exercises)
        return self


class AddSessionPlayersRequest(BaseModel):
    player_ids: list[uuid.UUID] = Field(min_length=1)

    @field_validator("player_ids")
    @classmethod
    def unique_ids(cls, value: list[uuid.UUID]) -> list[uuid.UUID]:
        if len(value) != len(set(value)):
            raise ValueError("Duplicate ids are not allowed")
        return value


class ReplaceSessionExercisesRequest(BaseModel):
    exercise_ids: list[uuid.UUID] | None = Field(default=None, min_length=1)
    exercises: list[ConfiguredSessionExerciseRequest] | None = Field(default=None, min_length=1)

    @model_validator(mode="after")
    def validate_exercise_payload(self) -> ReplaceSessionExercisesRequest:
        _validate_exercise_payload(self.exercise_ids, self.exercises)
        return self


class ConfiguredSessionExerciseRequest(BaseModel):
    cognitive_test_id: uuid.UUID
    difficulty: Difficulty
    parameters: dict[str, Any] = Field(default_factory=dict)

    model_config = {"extra": "forbid"}


def _validate_exercise_payload(
    exercise_ids: list[uuid.UUID] | None,
    exercises: list[ConfiguredSessionExerciseRequest] | None,
) -> None:
    if exercise_ids and exercises:
        raise ValueError("Provide either exercise_ids or exercises, not both")
    if not exercise_ids and not exercises:
        raise ValueError("One of exercise_ids or exercises is required")
    if exercise_ids:
        if len(exercise_ids) != len(set(exercise_ids)):
            raise ValueError("Duplicate ids are not allowed")
        return
    assert exercises is not None
    configured_ids = [exercise.cognitive_test_id for exercise in exercises]
    if len(configured_ids) != len(set(configured_ids)):
        raise ValueError("Duplicate cognitive_test_id values are not allowed")


class PlayerJoinRequest(BaseModel):
    personal_code: str = Field(min_length=4, max_length=128)
    session_code: str = Field(min_length=4, max_length=32)


class PlayerJoinResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_in: int
    session_id: uuid.UUID
    player_id: uuid.UUID
    session_player_id: uuid.UUID
    session_title: str


class PlayerExerciseProgressItem(BaseModel):
    session_exercise_id: uuid.UUID
    cognitive_test_id: uuid.UUID
    display_order: int
    slug: str
    name: str
    configuration: SessionExerciseConfigurationResponse | None = None
    configuration_status: Literal["absent", "valid", "invalid"] = "absent"
    attempt_status: AttemptStatusValue | None = None
    completed: bool = False


class PlayerSessionProgressResponse(BaseModel):
    session_id: uuid.UUID
    session_title: str
    session_status: SessionStatusValue
    participation_status: SessionPlayerStatusValue
    current_display_order: int | None
    exercises: list[PlayerExerciseProgressItem]
    completed_count: int
    remaining_count: int


class CompleteExerciseRequest(BaseModel):
    score: int = Field(ge=0, le=100)
    accuracy: Decimal = Field(ge=0, le=100)
    response_time_ms: int = Field(ge=0)
    result_data: dict[str, Any] = Field(default_factory=dict)


class SessionDashboardExercise(BaseModel):
    session_exercise_id: uuid.UUID
    cognitive_test_id: uuid.UUID
    display_order: int
    slug: str
    name: str
    configuration: SessionExerciseConfigurationResponse | None = None


class SessionDashboardPlayer(BaseModel):
    session_player_id: uuid.UUID
    player_id: uuid.UUID
    display_name: str
    status: SessionPlayerStatusValue
    completed_tests: int
    total_tests: int
    average_score: float | None = None
    joined_at: datetime


class SessionDashboardResult(BaseModel):
    id: uuid.UUID
    attempt_id: uuid.UUID
    session_player_id: uuid.UUID
    session_exercise_id: uuid.UUID
    test_slug: str
    score: int
    accuracy: Decimal
    response_time_ms: int
    result_data: dict[str, Any] = Field(default_factory=dict)
    completed_at: datetime | None = None


class SessionDashboardResponse(BaseModel):
    session: SessionResponse
    exercises: list[SessionDashboardExercise]
    players: list[SessionDashboardPlayer]
    results: list[SessionDashboardResult]
