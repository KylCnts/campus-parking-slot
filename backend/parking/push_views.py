"""Turn phone notifications (Web Push) on or off for the device the request comes from."""
from django.conf import settings
from rest_framework import permissions, serializers, status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from .models import PushSubscription
from .push import can_receive, push_enabled


class SubscriptionSerializer(serializers.Serializer):
    endpoint = serializers.URLField(max_length=2000)
    p256dh = serializers.CharField(max_length=200)
    auth = serializers.CharField(max_length=100)

    def to_internal_value(self, data):
        # Accept the browser's PushSubscription.toJSON() shape: {endpoint, keys: {p256dh, auth}}.
        keys = data.get("keys") if isinstance(data, dict) else None
        if isinstance(keys, dict):
            data = {"endpoint": data.get("endpoint"), "p256dh": keys.get("p256dh"), "auth": keys.get("auth")}
        return super().to_internal_value(data)

    def validate_endpoint(self, value):
        if not value.startswith("https://"):
            raise serializers.ValidationError("A push endpoint must use HTTPS.")
        return value


@api_view(["GET"])
@permission_classes([permissions.IsAuthenticated])
def push_config(request):
    """Whether phone notifications are available to this account, and the public key to subscribe with."""
    available = push_enabled() and can_receive(request.user)
    return Response({"available": available, "public_key": settings.VAPID_PUBLIC_KEY if available else ""})


@api_view(["POST"])
@permission_classes([permissions.IsAuthenticated])
def push_subscribe(request):
    if not push_enabled():
        return Response({"detail": "Phone notifications are not set up on the server."}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
    if not can_receive(request.user):
        return Response({"detail": "Phone notifications are for student assistants and faculty."}, status=status.HTTP_403_FORBIDDEN)
    s = SubscriptionSerializer(data=request.data)
    s.is_valid(raise_exception=True)
    d = s.validated_data
    # A device belongs to whoever signed in on it last.
    PushSubscription.objects.update_or_create(
        endpoint=d["endpoint"],
        defaults={
            "user": request.user,
            "p256dh": d["p256dh"],
            "auth": d["auth"],
            "user_agent": request.headers.get("User-Agent", "")[:300],
            "failures": 0,
        },
    )
    return Response({"enabled": True}, status=status.HTTP_201_CREATED)


@api_view(["POST"])
@permission_classes([permissions.IsAuthenticated])
def push_unsubscribe(request):
    endpoint = str(request.data.get("endpoint", ""))[:2000]
    if endpoint:
        PushSubscription.objects.filter(endpoint=endpoint, user=request.user).delete()
    return Response({"enabled": False})
