+++
title = "Terms of Use & Technical Disclaimer"
description = "Terms governing use of articles, code snippets, calculators, and hardware configuration guides published on WHS Lab (whs.hk)."
template = "trust-page.html"
+++

*Last updated: December 15, 2026*

By accessing or using **WHS Lab** (`https://whs.hk/`), you agree to the following Terms of Use and Technical Disclaimer.

## 1. Educational & Informational Purpose

All articles, shell scripts, `systemd` configurations, quantization formulas, and interactive calculators published on WHS Lab are provided **strictly for educational and engineering reference purposes**. While every guide is tested on real systems prior to publication (see our [Editorial Policy](/editorial-policy/)), hardware drivers, Linux kernel versions, GPU firmware, and open-source AI runtimes vary across environments.

## 2. Hardware, System Administration & Data Disclaimer

Configuring GPU drivers, kernel boot parameters (`IOMMU`, `amdgpu`, `nvidia`), power limits (`nvidia-smi -pl`), container privileges, automated agents, and storage filesystems carries inherent operational risks.

- **Use at Your Own Risk:** You assume full responsibility for backing up your data, validating firewall and sandbox boundaries, and monitoring GPU/system temperatures before applying any configuration in production or on personal hardware.
- **No Warranty:** WHS Lab and **Wong Heung Sang** provide all content and code *"AS IS"*, without warranties of any kind—express or implied—including fitness for a particular purpose, non-infringement, or uninterrupted availability. Under no circumstances shall the author be liable for data loss, hardware damage, service downtime, or indirect damages arising from use of information on this site.

## 3. Code Snippets vs. Editorial Content

- **Configuration & Code Snippets:** Unless otherwise noted, short shell commands, `systemd` service templates, and MCP boilerplate snippets presented inside code blocks may be freely adapted and used in your own personal or commercial projects.
- **Original Prose & Diagrams:** All original written articles, benchmark tables, and custom SVG architectural diagrams on `whs.hk` are copyright &copy; 2026 **Wong Heung Sang**. You may quote brief excerpts with clear attribution and a direct link back to the source URL, but full-article scraping, automated republication, or framing without written permission is prohibited.

## 4. Third-Party Trademarks

Product and project names referenced in technical documentation—such as Linux, Debian, NVIDIA, CUDA, AMD, ROCm, Vulkan, Apple, Blender, Docker, Hugging Face, and GitHub—are trademarks or registered trademarks of their respective owners. WHS Lab is an independent publication and is not affiliated with or endorsed by these organizations.

## 5. Governing Law & Contact

These Terms are governed by the laws of the **Hong Kong Special Administrative Region**. Questions regarding permissions or these Terms may be sent to **[contact@whs.hk](mailto:contact@whs.hk)**.
