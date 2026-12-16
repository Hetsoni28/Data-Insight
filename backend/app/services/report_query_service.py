import uuid
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ForbiddenException, ResourceNotFoundException
from app.models.user import User
from app.repositories.dataset import DatasetRepository
from app.services.dataset import DatasetService
from app.services.dataset_query_service import DatasetQueryService


class ReportQueryService:
    """Runs Report Builder queries against a dataset."""

    def __init__(self, session: AsyncSession):
        self.session = session
        self.dataset_repo = DatasetRepository(session)

    async def execute_query(
        self,
        dataset_id: uuid.UUID,
        query: dict[str, Any],
        actor: User,
        workspace_id: uuid.UUID | None = None,
    ) -> dict[str, Any]:
        """query = {
            "dimensions": ["region"],
            "metrics": [{"field": "revenue", "aggregation": "sum"}],
            "filters": [{"field": "year", "operator": "eq", "value": 2024}],
            "limit": 100,
        }
        """
        if not actor.tenant_id:
            raise ForbiddenException("User must belong to a tenant to query datasets.")

        dataset = await self.dataset_repo.get_tenant_dataset(
            actor.tenant_id, dataset_id,
        )
        if not dataset or (workspace_id and dataset.workspace_id != workspace_id):
            raise ResourceNotFoundException("Dataset", str(dataset_id))

        df = await DatasetService(self.session).load_dataframe(dataset)
        return DatasetQueryService.execute_query(df, query)
