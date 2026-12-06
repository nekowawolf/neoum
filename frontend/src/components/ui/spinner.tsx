import { FiLoader } from "react-icons/fi";
import type { IconBaseProps } from "react-icons";

function Spinner({ className = "", ...props }: IconBaseProps) {
  return <FiLoader data-slot="spinner" role="status" aria-label="Loading" className={`size-4 animate-spin ${className}`} {...props} />;
}

export { Spinner };