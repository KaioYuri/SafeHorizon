import itertools
from datetime import date, datetime, timedelta, timezone

import pytest

from safehorizon.usgs import (
    SchemaDriftError,
    UsgsClient,
    plan_windows,
    validate_header,
    yearly_slices,
)
from usgs_csv import build_csv, event

UTC = timezone.utc


def test_yearly_slices_cover_range_inclusive():
    slices = yearly_slices(date(2019, 6, 15), date(2021, 3, 1))
    assert slices == [
        (datetime(2019, 6, 15, tzinfo=UTC), datetime(2020, 1, 1, tzinfo=UTC)),
        (datetime(2020, 1, 1, tzinfo=UTC), datetime(2021, 1, 1, tzinfo=UTC)),
        (datetime(2021, 1, 1, tzinfo=UTC), datetime(2021, 3, 2, tzinfo=UTC)),
    ]


def test_plan_windows_splits_until_under_limit():
    def count(s, e):  # 10 eventos por hora
        return int((e - s) / timedelta(hours=1)) * 10

    start, end = datetime(2020, 1, 1, tzinfo=UTC), datetime(2020, 2, 1, tzinfo=UTC)
    windows = plan_windows(start, end, count, max_events=1_000)
    assert all(count(s, e) <= 1_000 for s, e in windows)
    assert windows[0][0] == start and windows[-1][1] == end
    assert all(a[1] == b[0] for a, b in itertools.pairwise(windows))


def test_plan_windows_skips_empty_windows():
    assert plan_windows(datetime(2020, 1, 1), datetime(2021, 1, 1), lambda s, e: 0) == []


def test_validate_header_accepts_usgs_format():
    validate_header(build_csv([event("a", "2024-01-01T00:00:00.000Z", 5.0)]))


def test_validate_header_detects_new_or_missing_columns():
    csv_text = build_csv([]).replace("magSource", "magAuthor")
    with pytest.raises(SchemaDriftError, match="magAuthor"):
        validate_header(csv_text)


def test_validate_header_detects_reordering():
    header, _, rest = build_csv([]).partition("\n")
    cols = header.split(",")
    cols[0], cols[1] = cols[1], cols[0]
    with pytest.raises(SchemaDriftError, match="ordem"):
        validate_header(",".join(cols) + "\n" + rest)


class FakeResponse:
    def __init__(self, status=200, text="", payload=None):
        self.status_code, self.text, self._payload = status, text, payload
        self.encoding = None

    def raise_for_status(self):
        if self.status_code >= 400:
            raise RuntimeError(self.status_code)

    def json(self):
        return self._payload


class FakeSession:
    def __init__(self, responses):
        self.responses = responses
        self.calls = []

    def get(self, url, params, timeout):
        self.calls.append((url.rsplit("/", 1)[-1], params))
        return self.responses.pop(0)


def test_client_sends_updatedafter_and_handles_no_content():
    session = FakeSession([FakeResponse(payload={"count": 3}), FakeResponse(status=204)])
    client = UsgsClient(session=session)
    start, end = datetime(2024, 1, 1, tzinfo=UTC), datetime(2024, 2, 1, tzinfo=UTC)
    updated = datetime(2024, 1, 15, 12, tzinfo=UTC)

    assert client.count(start, end, 4.5, updated) == 3
    assert client.fetch_csv(start, end, 4.5, updated) == ""
    endpoint, params = session.calls[1]
    assert endpoint == "query"
    assert params["updatedafter"] == "2024-01-15T12:00:00"
    assert params["starttime"] == "2024-01-01T00:00:00"
    assert params["format"] == "csv"
