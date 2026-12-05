from django.conf import settings
from django.contrib import admin
from django.urls import include, path

urlpatterns = [
    path("api/", include("accounts.urls")),
    path("api/", include("parking.urls")),
]
if settings.DJANGO_ADMIN_ENABLED:  # off in production unless DJANGO_ADMIN_ENABLED=True
    urlpatterns.append(path("admin/", admin.site.urls))
