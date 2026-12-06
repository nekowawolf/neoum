import Image from "next/image";

export default function Logo({ className = "" }: { className?: string }) {
  return <span className={`neoum-logo-frame relative inline-flex shrink-0 items-center justify-center overflow-hidden ${className}`}><Image src="/img/Neoum-transparent.png" alt="Neoum" fill sizes="56px" priority className="neoum-logo object-contain" /></span>;
}