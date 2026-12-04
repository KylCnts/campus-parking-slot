from django.urls import include, path
from rest_framework.routers import DefaultRouter

from . import cron, event_views, push_views, sessions, views

router = DefaultRouter()
router.register("areas", views.ParkingAreaViewSet, basename="area")
router.register("spaces", views.ParkingSpaceViewSet, basename="space")
router.register("vehicles", views.VehicleViewSet, basename="vehicle")
router.register("transactions", views.ParkingTransactionViewSet, basename="transaction")
router.register("incident-reports", views.IncidentReportViewSet, basename="incident-report")
router.register("notifications", views.NotificationViewSet, basename="notification")
router.register("activity-logs", views.ActivityLogViewSet, basename="activity-log")
router.register("audit-trail", views.AuditLogViewSet, basename="audit-trail")
router.register("sessions", sessions.ParkingSessionViewSet, basename="session")
router.register("events", event_views.ParkingEventViewSet, basename="event")
router.register("event-notifications", event_views.EventNotificationViewSet, basename="event-notification")

urlpatterns = [
    path("dashboard/summary/", views.dashboard_summary),
    path("analytics/", views.analytics),
    path("reports/", views.reports),
    path("settings/", views.parking_settings),
    path("meta/", views.meta),
    path("cron/run/", cron.run_schedule),
    path("push/config/", push_views.push_config),
    path("push/subscribe/", push_views.push_subscribe),
    path("push/unsubscribe/", push_views.push_unsubscribe),
    path("", include(router.urls)),
]
