import unittest

from place_ids import assign_ids, check_removals


def bakery(osm, x, name="Bäckerei"):
    return {"osm": osm, "name": name, "kind": "Bakery", "category": "grocery", "x": x, "y": 0}


class PlaceLinks(unittest.TestCase):
    def test_existing_links_win_even_when_a_new_name_sorts_first(self):
        before = [{"id": "town-baeckerei", **bakery("node/2", 0)}, {"id": "town-baeckerei-2", **bakery("node/3", 100)}]
        new = [bakery("node/1", 300), bakery("node/3", 100), bakery("node/2", 0, "Renamed")]
        places, retired = assign_ids(new, {"places": before}, "town-")
        self.assertEqual([p["id"] for p in places], ["town-baeckerei-3", "town-baeckerei-2", "town-baeckerei"])
        self.assertFalse(retired)

    def test_redrawn_building_keeps_link(self):
        before = [{"id": "baeckerei", **bakery("node/2", 0)}]
        places, retired = assign_ids([bakery("way/5", 8)], {"places": before}, "")
        self.assertEqual(places[0]["id"], "baeckerei")
        self.assertFalse(retired)

    def test_missing_place_returns_after_two_updates(self):
        before = [{"id": "baeckerei", **bakery("node/2", 0)}]
        places, retired = assign_ids([], {"places": before}, "")
        places, retired = assign_ids([bakery("node/5", 200)], {"places": places, "retired": retired}, "")
        self.assertEqual(places[0]["id"], "baeckerei-2")
        places, retired = assign_ids([bakery("node/2", 0), bakery("node/5", 200)], {"places": places, "retired": retired}, "")
        self.assertEqual(places, before + [{"id": "baeckerei-2", **bakery("node/5", 200)}])
        self.assertFalse(retired)

    def test_added_places_do_not_mask_mass_disappearances(self):
        entries = [{"id": str(i)} for i in range(12)]
        check_removals("town", entries[:10], entries[1:11])
        with self.assertRaisesRegex(ValueError, "town: 2 of 10"):
            check_removals("town", entries[:10], entries[2:])


if __name__ == "__main__":
    unittest.main()
