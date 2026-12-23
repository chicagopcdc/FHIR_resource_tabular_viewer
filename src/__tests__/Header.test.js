import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import Header from "../Header";

const SEARCH_PLACEHOLDER = "Search patients by name or ID...";
const SEARCH_DEBOUNCE_MS = 500;

const getSearchInput = () =>
  screen.getByPlaceholderText(SEARCH_PLACEHOLDER);

const advance = (ms) => {
  act(() => {
    jest.advanceTimersByTime(ms);
  });
};

describe("Header patient search debounce", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.runOnlyPendingTimers();
    jest.useRealTimers();
  });

  test("searches once after the user stops typing", () => {
    const onSearchChange = jest.fn();
    render(<Header onSearchChange={onSearchChange} />);

    const input = getSearchInput();
    fireEvent.change(input, { target: { value: "S" } });
    fireEvent.change(input, { target: { value: "Sm" } });
    fireEvent.change(input, { target: { value: "Smith" } });

    advance(SEARCH_DEBOUNCE_MS - 1);
    expect(onSearchChange).not.toHaveBeenCalled();

    advance(1);
    expect(onSearchChange).toHaveBeenCalledTimes(1);
    expect(onSearchChange).toHaveBeenCalledWith("Smith");
  });

  test("resets the debounce timer on each keystroke", () => {
    const onSearchChange = jest.fn();
    render(<Header onSearchChange={onSearchChange} />);

    const input = getSearchInput();
    fireEvent.change(input, { target: { value: "S" } });
    advance(300);
    fireEvent.change(input, { target: { value: "Sm" } });
    advance(300);

    expect(onSearchChange).not.toHaveBeenCalled();

    advance(SEARCH_DEBOUNCE_MS - 300);
    expect(onSearchChange).toHaveBeenCalledTimes(1);
    expect(onSearchChange).toHaveBeenCalledWith("Sm");
  });

  test("Enter searches immediately and cancels the pending debounce", () => {
    const onSearchChange = jest.fn();
    render(<Header onSearchChange={onSearchChange} />);

    const input = getSearchInput();
    fireEvent.change(input, { target: { value: "Smith" } });
    fireEvent.keyDown(input, { key: "Enter", code: "Enter", charCode: 13 });

    expect(onSearchChange).toHaveBeenCalledTimes(1);
    expect(onSearchChange).toHaveBeenCalledWith("Smith");

    advance(SEARCH_DEBOUNCE_MS);
    expect(onSearchChange).toHaveBeenCalledTimes(1);
  });

  test("Search button searches immediately and cancels the pending debounce", () => {
    const onSearchChange = jest.fn();
    render(<Header onSearchChange={onSearchChange} />);

    const input = getSearchInput();
    fireEvent.change(input, { target: { value: "Doe" } });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));

    expect(onSearchChange).toHaveBeenCalledTimes(1);
    expect(onSearchChange).toHaveBeenCalledWith("Doe");

    advance(SEARCH_DEBOUNCE_MS);
    expect(onSearchChange).toHaveBeenCalledTimes(1);
  });

  test("Clear cancels the pending debounce and resets the search immediately", () => {
    const onSearchChange = jest.fn();
    render(<Header onSearchChange={onSearchChange} searchTerm="Smith" />);

    const input = getSearchInput();
    fireEvent.change(input, { target: { value: "Smit" } });
    fireEvent.click(screen.getByTitle("Clear search"));

    expect(input).toHaveValue("");
    expect(onSearchChange).toHaveBeenCalledTimes(1);
    expect(onSearchChange).toHaveBeenCalledWith("");

    advance(SEARCH_DEBOUNCE_MS);
    expect(onSearchChange).toHaveBeenCalledTimes(1);
  });

  test("clears the timer when unmounted", () => {
    const onSearchChange = jest.fn();
    const { unmount } = render(<Header onSearchChange={onSearchChange} />);

    fireEvent.change(getSearchInput(), { target: { value: "Smith" } });
    unmount();
    advance(SEARCH_DEBOUNCE_MS);

    expect(onSearchChange).not.toHaveBeenCalled();
  });

  test("does not auto-search for an initial or restored search term", () => {
    const onSearchChange = jest.fn();
    render(<Header onSearchChange={onSearchChange} searchTerm="Restored" />);

    expect(getSearchInput()).toHaveValue("Restored");
    advance(SEARCH_DEBOUNCE_MS);
    expect(onSearchChange).not.toHaveBeenCalled();
  });
});
