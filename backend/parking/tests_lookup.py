from django.contrib.auth import get_user_model
from django.test import TransactionTestCase
from django.utils import timezone
from rest_framework.test import APIClient

from parking.models import Category, ParkingArea, ParkingSpace, ParkingTransaction, Vehicle

User = get_user_model()
PW = "Str0ng!Passw0rd"


class PlateLookupTests(TransactionTestCase):
    def setUp(self):
        ParkingSpace.objects.all().delete()
        ParkingArea.objects.all().delete()
        self.admin = User.objects.create_superuser(email="admin@x.edu", password=PW)
        area = ParkingArea.objects.create(name="Main Row", code="A")
        self.space = ParkingSpace.objects.create(slot_number="A-01", area=area, category=Category.FACULTY)
        owner = User.objects.create_user(email="o@gmail.com", password=PW, full_name="Owner", role="FACULTY", id_number="F1")
        for plate in ["NBC 1234", "XNBC 99", "ABC 1234", "NB 5"]:
            Vehicle.objects.create(plate_number=plate, owner=owner, category="FACULTY", vehicle_type="CAR", brand_model="Toyota Vios")
        Vehicle.objects.create(plate_number="NBC 777", owner=None, owner_name="Gone", category="FACULTY", is_active=False)  # retired
        self.c = APIClient()
        self.c.force_authenticate(self.admin)

    def plates(self, q, **params):
        return [r["vehicle"]["plate_number"] for r in self.c.get("/api/vehicles/lookup/", {"plate": q, **params}).data["results"]]

    def test_spacing_dashes_and_case_do_not_matter(self):
        for typed in ["NBC 1234", "nbc1234", "NBC-1234", " n b c 1 2 3 4 "]:
            self.assertEqual(self.plates(typed), ["NBC 1234"], typed)

    def test_suggestions_from_the_first_character_best_first(self):
        self.assertEqual(self.plates("nb"), ["NB 5", "NBC 1234", "XNBC 99"])  # prefix matches before contains
        self.assertEqual(self.plates("1234"), ["ABC 1234", "NBC 1234"])  # the digits alone work
        self.assertEqual(self.plates("n")[:2], ["NB 5", "NBC 1234"])
        r = self.c.get("/api/vehicles/lookup/", {"plate": "nb5"}).data["results"][0]
        self.assertEqual(r["match"], "exact")
        self.assertEqual(len(self.plates("1", limit=1)), 1)

    def test_retired_vehicles_only_while_still_parked(self):
        self.assertNotIn("NBC 777", self.plates("777"))
        retired = Vehicle.objects.get(plate_number="NBC 777")
        ParkingTransaction.objects.create(vehicle=retired, space=self.space, category="FACULTY", entry_time=timezone.now())
        r = self.c.get("/api/vehicles/lookup/", {"plate": "777"}).data["results"]
        self.assertEqual((r[0]["vehicle"]["plate_number"], r[0]["active_transaction"]["slot_number"], r[0]["vehicle"]["is_parked"]), ("NBC 777", "A-01", True))

    def test_blank_and_guards_only(self):
        self.assertEqual(self.c.get("/api/vehicles/lookup/", {"plate": " - "}).status_code, 400)
        member = User.objects.create_user(email="m@gmail.com", password=PW, full_name="M", role="FACULTY", id_number="F2")
        c = APIClient()
        c.force_authenticate(member)
        self.assertEqual(c.get("/api/vehicles/lookup/", {"plate": "nb"}).status_code, 403)
