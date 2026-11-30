from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Column,
    DateTime,
    ForeignKey,
    Integer,
    Numeric,
    SmallInteger,
    UniqueConstraint,
    func,
    true,
)
from sqlalchemy.orm import relationship

from app.models.base import Base


class EventTicketPackageModel(Base):
    """A purchasable ticket package for an event.

    Each package defines how many companions a graduate ticket covers
    (``companions_count`` in the range 0..10), whether it includes the shield and its
    price. The admin defines any number of these packages per event.
    """

    __tablename__ = "event_ticket_packages"

    id = Column(Integer, primary_key=True, index=True)
    event_id = Column(
        Integer,
        ForeignKey("events.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    companions_count = Column(SmallInteger, nullable=False)
    has_shield = Column(Boolean, nullable=False, default=True, server_default=true())
    price = Column(Numeric(10, 2), nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    event = relationship("EventModel", back_populates="packages")

    __table_args__ = (
        CheckConstraint(
            "companions_count >= 0 AND companions_count <= 10",
            name="chk_event_ticket_packages_count",
        ),
        CheckConstraint("price >= 0", name="chk_event_ticket_packages_price"),
        UniqueConstraint(
            "event_id",
            "companions_count",
            "has_shield",
            name="uq_event_ticket_packages_event_count_shield",
        ),
    )
