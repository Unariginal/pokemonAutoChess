import { useEffect, useState } from "react"

export const useKeyPress = (targetKey: string): boolean => {
  const [pressed, setPressed] = useState(false)
  const onKeydown = (event: KeyboardEvent) => {
    if (event.key === targetKey || (event.ctrlKey && targetKey === "Ctrl"))
      setPressed(true)
  }
  const onKeyup = (event: KeyboardEvent) => {
    if (event.key === targetKey || (!event.ctrlKey && targetKey === "Ctrl"))
      setPressed(false)
  }

  useEffect(() => {
    window.addEventListener("keydown", onKeydown)
    window.addEventListener("keyup", onKeyup)
    return () => {
      window.removeEventListener("keydown", onKeydown)
      window.removeEventListener("keyup", onKeyup)
    }
  }, [targetKey])

  return pressed
}

const NON_TEXT_INPUTS = new Set([
  "button",
  "checkbox",
  "color",
  "file",
  "image",
  "radio",
  "range",
  "reset",
  "submit"
])

/** Whether keys pressed while this element has focus are typing, not hotkeys. */
export function isTextField(element: EventTarget | null): boolean {
  if (!(element instanceof HTMLElement)) return false
  if (element.isContentEditable) return true
  if (element instanceof HTMLInputElement) {
    return !NON_TEXT_INPUTS.has(element.type)
  }
  return element instanceof HTMLTextAreaElement
}
