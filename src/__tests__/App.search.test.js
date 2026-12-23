import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import App from "../App";
import * as api from "../api";

jest.mock(
  "react-router-dom",
  () => {
    const React = require("react");
    const Fragment = ({ children }) =>
      React.createElement(React.Fragment, null, children);

    return {
      BrowserRouter: Fragment,
      Routes: Fragment,
      Route: ({ element }) => element || null,
      useParams: () => ({}),
      useNavigate: () => jest.fn(),
    };
  },
  { virtual: true }
);

jest.mock("../api", () => ({
  fetchResources: jest.fn(),
  loadPatients: jest.fn(),
  loadPatientsWithFilters: jest.fn(),
  searchPatientsByCondition: jest.fn(),
}));

jest.mock("../filterResourceCache", () => ({
  initializeFilterCache: jest.fn(() => Promise.resolve()),
  getFilterResources: jest.fn(),
  getFilterCacheStats: jest.fn(),
  clearFilterCache: jest.fn(),
}));

jest.mock("../DynamicFilterSidebar", () => {
  return function MockDynamicFilterSidebar({ onFilterChange }) {
    return (
      <button
        onClick={() =>
          onFilterChange({
            filters: { gender: ["male"] },
            general_filters: {},
          })
        }
      >
        Apply test filter
      </button>
    );
  };
});

jest.mock("../PatientTable", () => {
  return function MockPatientTable({
    patients,
    loading,
    pagination = {},
    onPageChange,
    onPageSizeChange,
  }) {
    return (
      <div
        data-testid="patient-table"
        data-loading={String(loading)}
        data-page={pagination.page}
      >
        <span data-testid="patient-ids">
          {patients.map((patient) => patient.id).join(",")}
        </span>
        <button
          onClick={() => onPageChange && onPageChange((pagination.page || 1) + 1)}
        >
          Next patient page
        </button>
        <button
          onClick={() => onPageSizeChange && onPageSizeChange(25)}
        >
          Change patient page size
        </button>
      </div>
    );
  };
});

jest.mock("../PatientDetails", () => () => null);
jest.mock("../LazyPatientDetails", () => () => null);
jest.mock("../LocalFileViewer", () => () => null);

const SEARCH_PLACEHOLDER = "Search patients by name or ID...";

const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

const patientResponse = (ids) => ({
  success: true,
  data: ids.map((id) => ({ resourceType: "Patient", id })),
  pagination: {
    total: ids.length,
    has_next: false,
    has_prev: false,
    next_query: null,
    prev_query: null,
  },
});

const initialResponse = () => patientResponse(["initial-patient"]);

const flush = async (callback) => {
  await act(async () => {
    if (callback) callback();
    await Promise.resolve();
  });
};

const advance = async (ms) => {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
};

const typeSearchAndWaitForDebounce = async (term) => {
  fireEvent.change(screen.getByPlaceholderText(SEARCH_PLACEHOLDER), {
    target: { value: term },
  });
  await advance(500);
  await advance(100);
};

const renderApp = async () => {
  await flush(() => {
    render(<App />);
  });
  // Flush the initial 100ms patient-loading effect.
  await advance(100);
};

describe("patient search request sequencing", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    sessionStorage.clear();
    window.history.pushState({}, "", "/");
    api.fetchResources.mockReset();
    api.loadPatientsWithFilters.mockReset();
    api.fetchResources.mockResolvedValue(patientResponse(["initial-patient"]));
    api.loadPatientsWithFilters.mockResolvedValue(patientResponse([]));
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  test("ignores a stale search response and keeps loading until the latest search resolves", async () => {
    const firstSearch = deferred();
    const secondSearch = deferred();

    api.fetchResources.mockImplementation((resourceType, params = {}) => {
      if (params.search === "first") return firstSearch.promise;
      if (params.search === "second") return secondSearch.promise;
      return Promise.resolve(initialResponse());
    });

    await renderApp();

    await typeSearchAndWaitForDebounce("first");
    await typeSearchAndWaitForDebounce("second");

    expect(api.fetchResources).toHaveBeenCalledWith(
      "Patient",
      expect.objectContaining({ search: "second" })
    );

    // The older request finishes first. It must not overwrite results or
    // prematurely clear the loading state while the newer request is pending.
    await flush(() => {
      firstSearch.resolve(patientResponse(["old-patient"]));
    });
    expect(screen.getByTestId("patient-table")).toHaveTextContent(
      "initial-patient"
    );
    expect(screen.getByTestId("patient-table")).toHaveAttribute(
      "data-loading",
      "true"
    );

    await flush(() => {
      secondSearch.resolve(patientResponse(["new-patient"]));
    });
    expect(screen.getByTestId("patient-table")).toHaveTextContent("new-patient");
    expect(screen.getByTestId("patient-table")).toHaveAttribute(
      "data-loading",
      "false"
    );
  });

  test("prevents an older filter response from overwriting a newer search result", async () => {
    const filterRequest = deferred();
    const searchRequest = deferred();

    api.loadPatientsWithFilters.mockImplementation(() => filterRequest.promise);
    api.fetchResources.mockImplementation((resourceType, params = {}) => {
      if (params.search === "smith") return searchRequest.promise;
      return Promise.resolve(initialResponse());
    });

    await renderApp();

    fireEvent.click(screen.getByText("Apply test filter"));
    await advance(100); // Let the filter-related effect fire.

    await typeSearchAndWaitForDebounce("smith");

    await flush(() => {
      searchRequest.resolve(patientResponse(["search-patient"]));
    });
    expect(screen.getByTestId("patient-table")).toHaveTextContent(
      "search-patient"
    );

    await flush(() => {
      filterRequest.resolve(patientResponse(["filter-patient"]));
    });
    expect(screen.getByTestId("patient-table")).toHaveTextContent(
      "search-patient"
    );
  });

  test("prevents an older search response from overwriting a newer filter result", async () => {
    const searchRequest = deferred();
    const filterRequest = deferred();

    api.fetchResources.mockImplementation((resourceType, params = {}) => {
      if (params.search === "smith") return searchRequest.promise;
      return Promise.resolve(initialResponse());
    });
    api.loadPatientsWithFilters.mockImplementation(() => filterRequest.promise);

    await renderApp();

    await typeSearchAndWaitForDebounce("smith");

    fireEvent.click(screen.getByTitle("Clear search"));
    fireEvent.click(screen.getByText("Apply test filter"));
    await advance(100);

    await flush(() => {
      filterRequest.resolve(patientResponse(["filter-patient"]));
    });
    expect(screen.getByTestId("patient-table")).toHaveTextContent(
      "filter-patient"
    );

    await flush(() => {
      searchRequest.resolve(patientResponse(["search-patient"]));
    });
    expect(screen.getByTestId("patient-table")).toHaveTextContent(
      "filter-patient"
    );
  });

  test("clears loading and shows no results when the latest search fails", async () => {
    const failingSearch = deferred();

    api.fetchResources.mockImplementation((resourceType, params = {}) => {
      if (params.search === "broken") return failingSearch.promise;
      return Promise.resolve(initialResponse());
    });

    await renderApp();
    await typeSearchAndWaitForDebounce("broken");

    await flush(() => {
      failingSearch.resolve({
        success: false,
        data: [],
        message: "Search failed",
      });
    });

    expect(screen.getByTestId("patient-ids")).toBeEmptyDOMElement();
    expect(screen.getByTestId("patient-table")).toHaveAttribute(
      "data-loading",
      "false"
    );
  });

  test("issues a single patient request on initial mount", async () => {
    await renderApp();
    await advance(1000);

    expect(api.fetchResources).toHaveBeenCalledTimes(1);
    expect(api.loadPatientsWithFilters).not.toHaveBeenCalled();
  });

  test("issues a single filtered request when filters are applied", async () => {
    await renderApp();
    api.loadPatientsWithFilters.mockClear();

    fireEvent.click(screen.getByText("Apply test filter"));
    await flush();
    await advance(1000);

    expect(api.loadPatientsWithFilters).toHaveBeenCalledTimes(1);
    expect(api.loadPatientsWithFilters).toHaveBeenCalledWith(
      expect.objectContaining({ _count: 50, _getpagesoffset: 0 }),
      { gender: ["male"] }
    );
  });

  test("issues a single request when the page changes", async () => {
    await renderApp();
    api.fetchResources.mockClear();

    fireEvent.click(screen.getByText("Next patient page"));
    await flush();
    await advance(1000);

    expect(api.fetchResources).toHaveBeenCalledTimes(1);
    expect(api.fetchResources).toHaveBeenCalledWith(
      "Patient",
      expect.objectContaining({ _count: 50, _getpagesoffset: 50 })
    );
    expect(screen.getByTestId("patient-table")).toHaveAttribute("data-page", "2");
  });

  test("issues a single filtered request when a filtered page changes", async () => {
    await renderApp();

    fireEvent.click(screen.getByText("Apply test filter"));
    await flush();
    await advance(1000);
    api.loadPatientsWithFilters.mockClear();

    fireEvent.click(screen.getByText("Next patient page"));
    await flush();
    await advance(1000);

    expect(api.loadPatientsWithFilters).toHaveBeenCalledTimes(1);
    expect(api.loadPatientsWithFilters).toHaveBeenCalledWith(
      expect.objectContaining({ _count: 50, _getpagesoffset: 50 }),
      { gender: ["male"] }
    );
  });

  test("issues a single request when the page size changes", async () => {
    await renderApp();
    api.fetchResources.mockClear();

    fireEvent.click(screen.getByText("Change patient page size"));
    await flush();
    await advance(1000);

    expect(api.fetchResources).toHaveBeenCalledTimes(1);
    expect(api.fetchResources).toHaveBeenCalledWith(
      "Patient",
      expect.objectContaining({ _count: 25, _getpagesoffset: 0 })
    );
  });

  test("issues a single request on refresh", async () => {
    await renderApp();
    api.fetchResources.mockClear();

    fireEvent.click(screen.getByText("Refresh"));
    await flush();
    await advance(1000);

    expect(api.fetchResources).toHaveBeenCalledTimes(1);
  });

  test("restores filtered session state with a single request for the restored page", async () => {
    sessionStorage.setItem(
      "patientListState",
      JSON.stringify({
        page: 2,
        filters: {
          filters: { gender: ["female"] },
        },
        searchTerm: "",
        timestamp: Date.now(),
      })
    );

    await renderApp();
    await advance(2000);

    expect(api.fetchResources).not.toHaveBeenCalled();
    expect(api.loadPatientsWithFilters).toHaveBeenCalledTimes(1);
    expect(api.loadPatientsWithFilters).toHaveBeenCalledWith(
      expect.objectContaining({ _count: 50, _getpagesoffset: 50 }),
      { gender: ["female"] }
    );
  });
});
